import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'crypto';
import { ClsService } from 'nestjs-cls';
import { AppModule } from './../src/app.module.js';
import {
  PrismaService,
  AllExceptionsFilter,
  ResponseInterceptor,
  RedisService,
  EMAIL_SENDER,
  AuthErrorCodes,
  HashUtil,
} from './../src/core/index.js';
import { SessionIssuer } from './../src/modules/auth/application/index.js';

const API = '/api/v1';
const PASSWORD = 'Sunny-Giraffe-42!';
const CLIENT = { ip: '203.0.113.7', userAgent: 'e2e' };

describe('Making an administrator takes effect at once, and the API never lowers one (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let issuer: SessionIssuer;

  const http = () => request(app.getHttpServer());
  const authed = (token: string) => ({ Authorization: `Bearer ${token}` });
  /** Any admin-only endpoint: 200 for an ADMIN token, 403 for a CUSTOMER token */
  const adminList = (token: string) =>
    http().get(`${API}/admin/users`).set(authed(token));
  const setRole = (token: string, id: string, role: 'ADMIN' | 'CUSTOMER') =>
    http()
      .patch(`${API}/admin/users/${id}/role`)
      .set(authed(token))
      .send({ role });
  const refresh = (refreshToken: string) =>
    http().post(`${API}/auth/refresh`).send({ refreshToken });

  const createUser = async (
    email: string,
    role: 'CUSTOMER' | 'ADMIN' = 'CUSTOMER',
  ) => {
    const id = randomUUID();
    await prisma.user.create({
      data: {
        id,
        role,
        displayName: email,
        credentials: {
          create: [
            {
              id: randomUUID(),
              provider: 'EMAIL',
              identifier: email,
              secret: await HashUtil.hashPassword(PASSWORD),
            },
          ],
        },
      },
    });
    return { id, email, role };
  };

  const sessionFor = (user: { id: string; role: 'CUSTOMER' | 'ADMIN' }) =>
    issuer.start({ ...user, status: 'ACTIVE' }, CLIENT);

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(EMAIL_SENDER)
      .useValue({ async send() {} })
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter(app.get(ClsService)));
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.setGlobalPrefix(API.replace('/', ''));
    await app.init();
    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    issuer = app.get(SessionIssuer);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await prisma.session.deleteMany();
    await prisma.userCredential.deleteMany();
    await prisma.user.deleteMany();
    await redis.getClient().flushdb();
  });

  it('a promoted customer gets admin access with the next token, and the old token stops working', async () => {
    const boss = await createUser('boss@example.com', 'ADMIN');
    const promoted = await createUser('promoted@example.com');
    const bossSession = await sessionFor(boss);
    const old = await sessionFor(promoted);
    await adminList(old.accessToken).expect(403);

    await setRole(bossSession.accessToken, promoted.id, 'ADMIN').expect(200);

    // The token they hold says CUSTOMER, so it no longer works...
    await adminList(old.accessToken).expect(401);
    // ...but their session is open: refreshing works and the new token carries ADMIN
    const renewed = await refresh(old.refreshToken).expect(200);
    await adminList(renewed.body.data.accessToken).expect(200);
  });

  it('an administrator cannot lower another administrator: 403 AUTH-023, nothing changes, nobody is logged out', async () => {
    const boss = await createUser('boss@example.com', 'ADMIN');
    const other = await createUser('other@example.com', 'ADMIN');
    const bossSession = await sessionFor(boss);
    const otherSession = await sessionFor(other);

    const res = await setRole(
      bossSession.accessToken,
      other.id,
      'CUSTOMER',
    ).expect(403);

    expect(res.body.code).toBe(AuthErrorCodes.ADMIN_CANNOT_BE_DEMOTED.code);
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: other.id } })).role,
    ).toBe('ADMIN');
    await adminList(otherSession.accessToken).expect(200);
    await adminList(bossSession.accessToken).expect(200);
  });

  it('refuses an administrator lowering themselves: 403 AUTH-022, and changes nothing', async () => {
    const boss = await createUser('boss@example.com', 'ADMIN');
    const bossSession = await sessionFor(boss);

    const res = await setRole(
      bossSession.accessToken,
      boss.id,
      'CUSTOMER',
    ).expect(403);

    expect(res.body.code).toBe(AuthErrorCodes.CANNOT_DEMOTE_SELF.code);
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: boss.id } })).role,
    ).toBe('ADMIN');
    await adminList(bossSession.accessToken).expect(200);
  });

  it('asking CUSTOMER for a customer does nothing, and their token keeps working', async () => {
    const boss = await createUser('boss@example.com', 'ADMIN');
    const customer = await createUser('customer@example.com');
    const bossSession = await sessionFor(boss);
    const customerSession = await sessionFor(customer);

    await setRole(bossSession.accessToken, customer.id, 'CUSTOMER').expect(200);

    await http()
      .get(`${API}/users/me`)
      .set(authed(customerSession.accessToken))
      .expect(200);
  });

  it('answers 404 for a user that does not exist, whichever role is asked for', async () => {
    const boss = await createUser('boss@example.com', 'ADMIN');
    const bossSession = await sessionFor(boss);

    await setRole(bossSession.accessToken, randomUUID(), 'ADMIN').expect(404);
    await setRole(bossSession.accessToken, randomUUID(), 'CUSTOMER').expect(
      404,
    );
  });
});
