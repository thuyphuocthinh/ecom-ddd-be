import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { vi } from 'vitest';
import request from 'supertest';
import { ClsService } from 'nestjs-cls';
import { UserRole } from '@prisma/client';
import { AppModule } from '../src/app.module.js';
import {
  AllExceptionsFilter,
  appConfig,
  EMAIL_SENDER,
  HashUtil,
  PrismaService,
  RedisService,
  ResponseInterceptor,
  type EmailMessage,
} from '../src/core/index.js';
import { AUTH_NEW_DEVICE_LOGIN } from '../src/modules/auth/domain/index.js';
import {
  AccountMailer,
  NewDeviceAlertEmailListener,
} from '../src/modules/auth/application/index.js';
import { OutboxPublisher } from '../src/modules/orders/infrastructure/outbox/outbox-publisher.service.js';
import { ordersConfig } from '../src/modules/orders/orders.config.js';

const API = '/api/v1';
const PASSWORD = 'Sunny-Giraffe-42!';
const DEV_A = '550e8400-e29b-41d4-a716-446655440001';
const DEV_B = '550e8400-e29b-41d4-a716-446655440002';

const mailbox = {
  sent: [] as EmailMessage[],
  async send(message: EmailMessage): Promise<void> {
    this.sent.push(message);
  },
};

function decodeJwtSubAndSid(token: string): { sub: string; sid: string } {
  const payloadB64 = token.split('.')[1];
  return JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
    sub: string;
    sid: string;
  };
}

describe('Customer Trusted Device Alert (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let outbox: OutboxPublisher;
  let listener: NewDeviceAlertEmailListener;

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(EMAIL_SENDER)
      .useValue(mailbox)
      .overrideProvider(ordersConfig.KEY)
      .useValue({
        outboxIntervalMs: 0,
        outboxBatchSize: 50,
        maintenanceIntervalSeconds: 0,
      })
      .overrideProvider(appConfig.KEY)
      .useValue({
        name: 'Ecom',
        storefrontUrl: 'https://shop.ecom.vn',
      })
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
    app.setGlobalPrefix('api/v1');
    await app.init();

    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    outbox = app.get(OutboxPublisher);
    listener = app.get(NewDeviceAlertEmailListener);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await prisma.outboxEvent.deleteMany();
    await prisma.inboxMessage.deleteMany();
    await prisma.trustedDevice.deleteMany();
    await prisma.session.deleteMany();
    await prisma.userCredential.deleteMany();
    await prisma.user.deleteMany();
    await redis.getClient().flushdb();
    mailbox.sent.length = 0;
  });

  async function registerCustomer(email: string, deviceId = DEV_A) {
    await http()
      .post(`${API}/auth/register`)
      .send({ email, password: PASSWORD })
      .expect(202);

    const regMail = [...mailbox.sent]
      .reverse()
      .find((m) => m.to === email.toLowerCase());
    const code = regMail?.text.match(/\b(\d{6})\b/)?.[1];
    if (!code) throw new Error(`Missing OTP for ${email}`);
    mailbox.sent.length = 0;

    const res = await http()
      .post(`${API}/auth/verify-email`)
      .set('X-Device-Id', deviceId)
      .set('User-Agent', 'Chrome/128 Windows')
      .send({ email, code, password: PASSWORD })
      .expect(200);

    return res.body.data as { accessToken: string; refreshToken: string };
  }

  it('trusts initial device silently on registration and stays silent on known device logins (AC-15, AC-16)', async () => {
    const email = 'trusted-owner@example.com';
    const regTokens = await registerCustomer(email, DEV_A);
    const { sub: userId } = decodeJwtSubAndSid(regTokens.accessToken);

    const trustedAfterReg = await prisma.trustedDevice.findMany({
      where: { userId },
    });
    expect(trustedAfterReg).toHaveLength(1);
    expect(trustedAfterReg[0].deviceId).toBe(DEV_A);

    const outboxAfterReg = await prisma.outboxEvent.findMany({
      where: { type: AUTH_NEW_DEVICE_LOGIN },
    });
    expect(outboxAfterReg).toHaveLength(0);

    const loginRes = await http()
      .post(`${API}/auth/login`)
      .set('X-Device-Id', DEV_A)
      .set('User-Agent', 'Chrome/129 Windows')
      .send({ email, password: PASSWORD })
      .expect(200);
    expect(loginRes.body.data.accessToken).toEqual(expect.any(String));

    await outbox.runOnce();
    expect(mailbox.sent).toHaveLength(0);
    const trustedAfterLogin = await prisma.trustedDevice.findMany({
      where: { userId },
    });
    expect(trustedAfterLogin).toHaveLength(1);
    expect(trustedAfterLogin[0].deviceName).toBe('Chrome/129 Windows');
  });

  it('emits outbox alert without PII on new device login, retries after failure, and enforces inbox idempotency (AC-17, AC-18)', async () => {
    const email = 'alert-target@example.com';
    await registerCustomer(email, DEV_A);

    const loginRes = await http()
      .post(`${API}/auth/login`)
      .set('X-Device-Id', DEV_B)
      .set(
        'User-Agent',
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
      )
      .send({ email, password: PASSWORD })
      .expect(200);

    const { sub: userId, sid: sidB } = decodeJwtSubAndSid(
      loginRes.body.data.accessToken,
    );

    const events = await prisma.outboxEvent.findMany({
      where: { type: AUTH_NEW_DEVICE_LOGIN },
    });
    expect(events).toHaveLength(1);
    expect(events[0].aggregateId).toBe(sidB);
    expect('email' in (events[0].payload as Record<string, unknown>)).toBe(
      false,
    );

    // Simulate transient queue failure when consumer handles event for the first time:
    // Outbox publishes to EventBus, listener catches & releases InboxMessage so redelivery can retry.
    const mailerSpy = vi
      .spyOn(app.get(AccountMailer), 'sendNewDeviceLogin')
      .mockRejectedValueOnce(new Error('queue down'));
    const publishRound = await outbox.runOnce();
    expect(publishRound.sent).toBe(1);
    expect(publishRound.failure).toBeNull();
    mailerSpy.mockRestore();

    expect(await prisma.inboxMessage.count()).toBe(0);
    expect(mailbox.sent).toHaveLength(0);

    // Consumer redelivery retries cleanly and sends 1 email
    await listener.handle({
      id: events[0].id,
      name: AUTH_NEW_DEVICE_LOGIN,
      occurredAt: events[0].createdAt,
      data: events[0].payload as Record<string, unknown>,
    });

    expect(mailbox.sent).toHaveLength(1);
    expect(mailbox.sent[0].to).toBe(email);
    expect(mailbox.sent[0].html).toContain(
      `https://shop.ecom.vn/account/profile?sessionId=${encodeURIComponent(sidB)}#sessions`,
    );

    // Duplicate delivery from broker must be dropped by InboxMessage
    await listener.handle({
      id: events[0].id,
      name: AUTH_NEW_DEVICE_LOGIN,
      occurredAt: events[0].createdAt,
      data: events[0].payload as Record<string, unknown>,
    });
    expect(mailbox.sent).toHaveLength(1);
    expect(await prisma.trustedDevice.count({ where: { userId } })).toBe(2);
  });

  it('untrusts revoked device session on DELETE /auth/sessions/:id and alerts again if it returns (AC-20)', async () => {
    const email = 'revoke-flow@example.com';
    const tokensA = await registerCustomer(email, DEV_A);

    const loginB = await http()
      .post(`${API}/auth/login`)
      .set('X-Device-Id', DEV_B)
      .set('User-Agent', 'Firefox/131')
      .send({ email, password: PASSWORD })
      .expect(200);
    const { sid: sidB } = decodeJwtSubAndSid(loginB.body.data.accessToken);

    await outbox.runOnce();
    expect(mailbox.sent).toHaveLength(1);
    mailbox.sent.length = 0;

    // Session list never leaks deviceId
    const listRes = await http()
      .get(`${API}/auth/sessions`)
      .set('Authorization', `Bearer ${tokensA.accessToken}`)
      .expect(200);
    for (const s of listRes.body.data as Array<Record<string, unknown>>) {
      expect('deviceId' in s).toBe(false);
    }

    // Revoking sidB removes DEV_B from TrustedDevice
    await http()
      .delete(`${API}/auth/sessions/${sidB}`)
      .set('Authorization', `Bearer ${tokensA.accessToken}`)
      .expect(204);

    const remainingTrusted = await prisma.trustedDevice.findMany();
    expect(remainingTrusted.map((d) => d.deviceId)).toEqual([DEV_A]);

    // Logging in again with DEV_B triggers a fresh alert
    await http()
      .post(`${API}/auth/login`)
      .set('X-Device-Id', DEV_B)
      .set('User-Agent', 'Firefox/131')
      .send({ email, password: PASSWORD })
      .expect(200);

    await outbox.runOnce();
    expect(mailbox.sent).toHaveLength(1);
  });

  it('alerts on customer login without X-Device-Id and completely excludes Admin logins (AC-17, AC-19)', async () => {
    const custEmail = 'no-device@example.com';
    await registerCustomer(custEmail, DEV_A);

    await http()
      .post(`${API}/auth/login`)
      .set('User-Agent', 'curl/8.0')
      .send({ email: custEmail, password: PASSWORD })
      .expect(200);

    await outbox.runOnce();
    expect(mailbox.sent).toHaveLength(1);
    expect(mailbox.sent[0].to).toBe(custEmail);
    mailbox.sent.length = 0;

    // Seed an Admin user and log in via /admin/auth/login
    const adminPasswordHash = await HashUtil.hashPassword(PASSWORD);
    await prisma.user.create({
      data: {
        id: 'admin-e2e-1',
        role: UserRole.ADMIN,
        status: 'ACTIVE',
        credentials: {
          create: {
            id: 'cred-admin-e2e-1',
            provider: 'EMAIL',
            identifier: 'admin.e2e@ecom.local',
            secret: adminPasswordHash,
          },
        },
      },
    });

    await http()
      .post(`${API}/admin/auth/login`)
      .set('X-Device-Id', DEV_B)
      .set('User-Agent', 'Admin Browser')
      .send({ email: 'admin.e2e@ecom.local', password: PASSWORD })
      .expect(200);

    await outbox.runOnce();
    expect(mailbox.sent).toHaveLength(0);
    expect(
      await prisma.trustedDevice.count({ where: { userId: 'admin-e2e-1' } }),
    ).toBe(0);
  });
});
