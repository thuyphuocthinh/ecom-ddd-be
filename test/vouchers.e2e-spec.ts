import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { ClsService } from 'nestjs-cls';
import { AppModule } from './../src/app.module.js';
import {
  PrismaService,
  AllExceptionsFilter,
  ResponseInterceptor,
  RedisService,
  EMAIL_SENDER,
} from './../src/core/index.js';
import type { EmailMessage } from './../src/core/index.js';

const API = '/api/v1';
const VOUCHERS = `${API}/vouchers`;
const PASSWORD = 'Sunny-Giraffe-42!';

const mailbox = {
  sent: [] as EmailMessage[],
  async send(message: EmailMessage): Promise<void> {
    this.sent.push(message);
  },
};

describe('Vouchers (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;

  const http = () => request(app.getHttpServer());
  const authed = (token: string) => ({ Authorization: `Bearer ${token}` });
  const list = (token: string) => http().get(VOUCHERS).set(authed(token));
  const preview = (token: string, code: unknown) =>
    http().post(`${VOUCHERS}/preview`).set(authed(token)).send({ code });
  const addToCart = (token: string, skuId: string, quantity = 1) =>
    http()
      .post(`${API}/cart/items`)
      .set(authed(token))
      .send({ skuId, quantity })
      .expect(201);

  const registerWithPassword = async (email: string) => {
    await http()
      .post(`${API}/auth/register`)
      .send({ email, password: PASSWORD })
      .expect(202);
    const code = [...mailbox.sent]
      .reverse()
      .find((m) => m.to === email)!
      .text.match(/\b(\d{6})\b/)![1];
    const res = await http()
      .post(`${API}/auth/verify-email`)
      .send({ email, code, password: PASSWORD })
      .expect(200);
    mailbox.sent.length = 0;
    return res.body.data.accessToken as string;
  };

  const voucher = (
    id: string,
    code: string,
    overrides: Record<string, unknown> = {},
  ) =>
    prisma.voucher.create({
      data: {
        id,
        code,
        name: `Voucher ${code}`,
        type: 'FIXED_AMOUNT',
        value: 50_000,
        minOrderValue: 200_000,
        totalLimit: 100,
        perUserLimit: 1,
        startsAt: new Date(Date.now() - 3600_000),
        endsAt: new Date(Date.now() + 86_400_000),
        ...overrides,
      },
    });

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(EMAIL_SENDER)
      .useValue(mailbox)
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
  });

  const clear = async () => {
    // also clears the rate limit counters, so signing people up does not run into them
    await redis.getClient().flushdb();
    await prisma.order.deleteMany();
    await prisma.voucher.deleteMany();
    await prisma.reservation.deleteMany();
    await prisma.skuStock.deleteMany();
    await prisma.sku.deleteMany();
    await prisma.product.deleteMany();
    await prisma.category.deleteMany();
    await prisma.userCredential.deleteMany();
    await prisma.user.deleteMany();
  };

  beforeEach(async () => {
    await clear();
    mailbox.sent.length = 0;
    await prisma.category.create({
      data: { id: 'v_cat', name: 'C', path: '/v_cat/' },
    });
    await prisma.product.create({
      data: {
        id: 'V_P',
        categoryId: 'v_cat',
        name: 'AirPods',
        status: 'PUBLISHED',
      },
    });
    await prisma.sku.create({
      data: {
        id: 'V_S1',
        productId: 'V_P',
        price: 320_000,
        attributes: { color: 'White' },
        skuCode: 'V-S1',
      },
    });
    await prisma.skuStock.create({ data: { skuId: 'V_S1', onHand: 10 } });
  });

  afterAll(async () => {
    await clear();
    await app.close();
  });

  it('refuses both endpoints without a token (AC-16)', async () => {
    await http().get(VOUCHERS).expect(401);
    await http().post(`${VOUCHERS}/preview`).send({ code: 'X' }).expect(401);
  });

  it('previews a voucher on the cart without taking a use (AC-1, AC-2)', async () => {
    await voucher('v1', 'GIAM50K', { totalLimit: 1 });
    const token = await registerWithPassword('jane@example.com');
    await addToCart(token, 'V_S1'); // 320.000

    const first = await preview(token, ' giam50k ').expect(200);
    await preview(token, 'GIAM50K').expect(200);
    await preview(token, 'GIAM50K').expect(200);

    expect(first.body.data).toEqual({
      code: 'GIAM50K',
      name: 'Voucher GIAM50K',
      discountType: 'FIXED_AMOUNT',
      discountAmount: 50_000,
      subtotal: 320_000,
      total: 270_000,
    });
    // Previewing again and again did not use up the voucher's only use
    expect(await prisma.order.count()).toBe(0);
    const other = await registerWithPassword('john@example.com');
    await addToCart(other, 'V_S1');
    await preview(other, 'GIAM50K').expect(200);
  });

  it('answers each reason a voucher cannot be used with its own code (AC-3)', async () => {
    await voucher('v_off', 'OFF', { active: false });
    await voucher('v_big', 'BIGONLY', { minOrderValue: 900_000 });
    const token = await registerWithPassword('jane@example.com');
    await addToCart(token, 'V_S1');

    const missing = await preview(token, 'NOPE').expect(404);
    expect(missing.body.code).toBe('VOU-001');
    const off = await preview(token, 'OFF').expect(409);
    expect(off.body.code).toBe('VOU-002');
    expect(off.body.errors).toMatchObject({ reason: 'DISABLED' });
    const big = await preview(token, 'BIGONLY').expect(409);
    expect(big.body.code).toBe('VOU-003');
    expect(big.body.errors).toMatchObject({
      reason: 'BELOW_MINIMUM',
      minOrderValue: 900_000,
    });
  });

  it('says ORD-003 for an empty cart, and 400 for a code that is missing or not text', async () => {
    await voucher('v1', 'GIAM50K');
    const token = await registerWithPassword('jane@example.com');

    expect((await preview(token, 'GIAM50K').expect(409)).body.code).toBe(
      'ORD-003',
    );
    await preview(token, '').expect(400);
    await preview(token, 12345).expect(400);
    await http()
      .post(`${VOUCHERS}/preview`)
      .set(authed(token))
      .send({})
      .expect(400);
  });

  it('lists the running vouchers with the usable ones marked and a reason for the others (AC-18)', async () => {
    await voucher('v_a', 'USABLE');
    await voucher('v_b', 'TOOBIG', { minOrderValue: 900_000 });
    await voucher('v_off', 'OFF', { active: false });
    await voucher('v_future', 'LATER', {
      startsAt: new Date(Date.now() + 3600_000),
      endsAt: new Date(Date.now() + 7200_000),
    });
    const token = await registerWithPassword('jane@example.com');
    await addToCart(token, 'V_S1');

    const res = await list(token).expect(200);
    const byCode = new Map<string, Record<string, unknown>>(
      res.body.data.map((v: { code: string }) => [v.code, v]),
    );

    expect(byCode.get('USABLE')).toMatchObject({
      usable: true,
      reason: null,
      discountAmount: 50_000,
    });
    expect(byCode.get('TOOBIG')).toMatchObject({
      usable: false,
      reason: 'BELOW_MINIMUM',
      discountAmount: null,
    });
    expect(byCode.has('OFF')).toBe(false);
    expect(byCode.has('LATER')).toBe(false);
    // Nothing internal leaks: no ids, no counts
    for (const item of byCode.values()) {
      expect(item).not.toHaveProperty('id');
      expect(item).not.toHaveProperty('voucherId');
      expect(item).not.toHaveProperty('used');
    }
  });

  it('lists nothing as an empty list, and every voucher as unusable for an empty cart', async () => {
    const token = await registerWithPassword('jane@example.com');
    expect((await list(token).expect(200)).body.data).toEqual([]);

    await voucher('v_a', 'FREE', { minOrderValue: 0 });
    const res = await list(token).expect(200);
    expect(res.body.data[0]).toMatchObject({
      code: 'FREE',
      usable: false,
      reason: 'BELOW_MINIMUM',
    });
  });

  it('allows 10 previews a minute and then answers 429, with the list counted on its own (AC-15)', async () => {
    await voucher('v1', 'GIAM50K');
    const token = await registerWithPassword('jane@example.com');
    await addToCart(token, 'V_S1');

    // Wrong codes count like right ones
    for (let i = 0; i < 10; i++) {
      await preview(token, i % 2 === 0 ? 'GIAM50K' : `NOPE${i}`);
    }
    await preview(token, 'GIAM50K').expect(429);
    await list(token).expect(200);
  });
});
