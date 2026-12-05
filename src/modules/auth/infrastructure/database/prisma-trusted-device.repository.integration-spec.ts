import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '@/core/index.js';
import {
  newDeviceLoginOutboxEvent,
  TrustedDevice,
} from '../../domain/index.js';
import { PrismaTrustedDeviceRepository } from './prisma-trusted-device.repository.js';

const USER_PREFIX = 'u-td-int-';
const INBOX_SOURCE = 'auth.new-device-alert-email.int-test';

describe('PrismaTrustedDeviceRepository (Integration)', () => {
  let repository: PrismaTrustedDeviceRepository;
  let prisma: PrismaService;

  const cleanup = async () => {
    await prisma.outboxEvent.deleteMany({
      where: {
        aggregateId: { startsWith: 'sess-td-int-' },
      },
    });
    await prisma.inboxMessage.deleteMany({
      where: { source: INBOX_SOURCE },
    });
    await prisma.trustedDevice.deleteMany({
      where: { userId: { startsWith: USER_PREFIX } },
    });
    await prisma.user.deleteMany({
      where: { id: { startsWith: USER_PREFIX } },
    });
  };

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PrismaTrustedDeviceRepository, PrismaService],
    }).compile();
    repository = module.get(PrismaTrustedDeviceRepository);
    prisma = module.get(PrismaService);
  });

  beforeEach(cleanup);

  afterAll(async () => {
    await cleanup();
    await prisma.$disconnect();
  });

  it('concurrent logins with same new deviceId trust once and emit at most one OutboxEvent (AC-18)', async () => {
    await prisma.user.create({
      data: { id: `${USER_PREFIX}1`, role: 'CUSTOMER', status: 'ACTIVE' },
    });

    const now = new Date('2026-12-04T12:00:00Z');
    const deviceId = 'device-race-1234567890';
    const d1 = TrustedDevice.trust({
      id: 'td-race-1',
      userId: `${USER_PREFIX}1`,
      deviceId,
      userAgent: 'Chrome/128',
      ipAddress: '203.0.113.1',
      now,
    });
    const d2 = TrustedDevice.trust({
      id: 'td-race-2',
      userId: `${USER_PREFIX}1`,
      deviceId,
      userAgent: 'Chrome/128',
      ipAddress: '203.0.113.2',
      now: new Date('2026-12-04T12:00:01Z'),
    });

    const results = await Promise.all([
      repository.recordVisit(
        d1,
        newDeviceLoginOutboxEvent({
          sessionId: 'sess-td-int-1',
          userId: `${USER_PREFIX}1`,
          deviceName: d1.deviceName,
          ipAddress: d1.ipAddress,
          occurredAt: now,
        }),
      ),
      repository.recordVisit(
        d2,
        newDeviceLoginOutboxEvent({
          sessionId: 'sess-td-int-2',
          userId: `${USER_PREFIX}1`,
          deviceName: d2.deviceName,
          ipAddress: d2.ipAddress,
          occurredAt: now,
        }),
      ),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);

    const trustedRows = await prisma.trustedDevice.findMany({
      where: { userId: `${USER_PREFIX}1` },
    });
    expect(trustedRows).toHaveLength(1);

    const outboxRows = await prisma.outboxEvent.findMany({
      where: { aggregateId: { startsWith: 'sess-td-int-' } },
    });
    expect(outboxRows).toHaveLength(1);
    expect(outboxRows[0].type).toBe('auth.new_device_login');
  });

  it('refreshes lastSeenAt on revisit without creating duplicate OutboxEvent (AC-16)', async () => {
    await prisma.user.create({
      data: { id: `${USER_PREFIX}2`, role: 'CUSTOMER', status: 'ACTIVE' },
    });

    const t1 = new Date('2026-12-04T10:00:00Z');
    const t2 = new Date('2026-12-04T15:00:00Z');
    const deviceId = 'device-known-123456789';

    await expect(
      repository.recordVisit(
        TrustedDevice.trust({
          id: 'td-known-1',
          userId: `${USER_PREFIX}2`,
          deviceId,
          userAgent: 'Chrome/127',
          ipAddress: '203.0.113.10',
          now: t1,
        }),
      ),
    ).resolves.toBe(true);

    await expect(
      repository.recordVisit(
        TrustedDevice.trust({
          id: 'td-known-2',
          userId: `${USER_PREFIX}2`,
          deviceId,
          userAgent: 'Chrome/128',
          ipAddress: '203.0.113.11',
          now: t2,
        }),
        newDeviceLoginOutboxEvent({
          sessionId: 'sess-td-int-3',
          userId: `${USER_PREFIX}2`,
          deviceName: 'Chrome/128',
          ipAddress: '203.0.113.11',
          occurredAt: t2,
        }),
      ),
    ).resolves.toBe(false);

    const [saved] = await prisma.trustedDevice.findMany({
      where: { userId: `${USER_PREFIX}2` },
    });
    expect(saved.trustedAt).toEqual(t1);
    expect(saved.lastSeenAt).toEqual(t2);
    expect(saved.deviceName).toBe('Chrome/128');

    const outboxRows = await prisma.outboxEvent.findMany({
      where: { aggregateId: 'sess-td-int-3' },
    });
    expect(outboxRows).toHaveLength(0);
  });

  it('enforces InboxMessage idempotency and allows retry after releaseAlertInbox (AC-18)', async () => {
    const msgId = 'evt-td-int-1';

    await expect(repository.claimAlertInbox(INBOX_SOURCE, msgId)).resolves.toBe(
      true,
    );
    await expect(repository.claimAlertInbox(INBOX_SOURCE, msgId)).resolves.toBe(
      false,
    );

    await repository.releaseAlertInbox(INBOX_SOURCE, msgId);

    await expect(repository.claimAlertInbox(INBOX_SOURCE, msgId)).resolves.toBe(
      true,
    );
  });

  it('untrustMany deletes only target user devices (AC-20)', async () => {
    await prisma.user.createMany({
      data: [
        { id: `${USER_PREFIX}u1`, role: 'CUSTOMER', status: 'ACTIVE' },
        { id: `${USER_PREFIX}u2`, role: 'CUSTOMER', status: 'ACTIVE' },
      ],
    });
    const sharedDevice = 'device-shared-12345678';
    const now = new Date('2026-12-04T12:00:00Z');
    await repository.recordVisit(
      TrustedDevice.trust({
        id: 'td-u1',
        userId: `${USER_PREFIX}u1`,
        deviceId: sharedDevice,
        userAgent: 'Safari',
        ipAddress: '1.1.1.1',
        now,
      }),
    );
    await repository.recordVisit(
      TrustedDevice.trust({
        id: 'td-u2',
        userId: `${USER_PREFIX}u2`,
        deviceId: sharedDevice,
        userAgent: 'Safari',
        ipAddress: '2.2.2.2',
        now,
      }),
    );

    await repository.untrustMany(`${USER_PREFIX}u1`, [sharedDevice]);

    expect(
      await prisma.trustedDevice.count({
        where: { userId: `${USER_PREFIX}u1` },
      }),
    ).toBe(0);
    expect(
      await prisma.trustedDevice.count({
        where: { userId: `${USER_PREFIX}u2` },
      }),
    ).toBe(1);
  });
});
