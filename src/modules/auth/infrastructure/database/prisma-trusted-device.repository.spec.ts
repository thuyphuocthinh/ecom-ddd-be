import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '@/core/index.js';
import {
  newDeviceLoginOutboxEvent,
  TrustedDevice,
} from '../../domain/index.js';
import { PrismaTrustedDeviceRepository } from './prisma-trusted-device.repository.js';

const NOW = new Date('2026-12-04T10:00:00Z');

describe('PrismaTrustedDeviceRepository', () => {
  let repo: PrismaTrustedDeviceRepository;
  let txQueryRaw: ReturnType<typeof vi.fn>;
  let txOutboxCreate: ReturnType<typeof vi.fn>;
  let rootOutboxCreate: ReturnType<typeof vi.fn>;
  let trustedDeviceDeleteMany: ReturnType<typeof vi.fn>;
  let inboxDeleteMany: ReturnType<typeof vi.fn>;
  let executeRaw: ReturnType<typeof vi.fn>;

  const makeDevice = () =>
    TrustedDevice.trust({
      id: 'td-1',
      userId: 'user-1',
      deviceId: 'device-1234567890abcdef',
      userAgent: 'Chrome/128',
      ipAddress: '203.0.113.7',
      now: NOW,
    });

  beforeEach(() => {
    txQueryRaw = vi.fn().mockResolvedValue([{ inserted: true }]);
    txOutboxCreate = vi.fn().mockResolvedValue(undefined);
    rootOutboxCreate = vi.fn().mockResolvedValue(undefined);
    trustedDeviceDeleteMany = vi.fn().mockResolvedValue({ count: 1 });
    inboxDeleteMany = vi.fn().mockResolvedValue({ count: 1 });
    executeRaw = vi.fn().mockResolvedValue(1);

    const prisma = {
      $transaction: vi.fn((fn: (tx: unknown) => unknown) =>
        fn({
          $queryRaw: txQueryRaw,
          outboxEvent: { create: txOutboxCreate },
        }),
      ),
      $executeRaw: executeRaw,
      outboxEvent: { create: rootOutboxCreate },
      trustedDevice: { deleteMany: trustedDeviceDeleteMany },
      inboxMessage: { deleteMany: inboxDeleteMany },
    };

    repo = new PrismaTrustedDeviceRepository(
      prisma as unknown as PrismaService,
    );
  });

  it('inserts trusted device and writes outbox event in same tx when inserted=true and alertOnNew is given', async () => {
    const alert = newDeviceLoginOutboxEvent({
      sessionId: 'sid-1',
      userId: 'user-1',
      deviceName: 'Chrome/128',
      ipAddress: '203.0.113.7',
      occurredAt: NOW,
    });

    const isNew = await repo.recordVisit(makeDevice(), alert);

    expect(isNew).toBe(true);
    expect(txQueryRaw).toHaveBeenCalledOnce();
    expect(txOutboxCreate).toHaveBeenCalledWith({
      data: {
        id: alert.id,
        type: alert.type,
        aggregateId: alert.aggregateId,
        payload: alert.payload,
      },
    });
  });

  it('skips outbox creation on revisit (inserted=false) or first registration without alertOnNew', async () => {
    txQueryRaw.mockResolvedValueOnce([{ inserted: false }]);
    const alert = newDeviceLoginOutboxEvent({
      sessionId: 'sid-1',
      userId: 'user-1',
      deviceName: 'Chrome/128',
      ipAddress: '203.0.113.7',
      occurredAt: NOW,
    });

    await expect(repo.recordVisit(makeDevice(), alert)).resolves.toBe(false);
    expect(txOutboxCreate).not.toHaveBeenCalled();

    txQueryRaw.mockResolvedValueOnce([{ inserted: true }]);
    await expect(repo.recordVisit(makeDevice())).resolves.toBe(true);
    expect(txOutboxCreate).not.toHaveBeenCalled();
  });

  it('enqueues standalone alert directly when no deviceId was present', async () => {
    const alert = newDeviceLoginOutboxEvent({
      sessionId: 'sid-2',
      userId: 'user-1',
      deviceName: 'PostmanRuntime',
      ipAddress: '203.0.113.8',
      occurredAt: NOW,
    });

    await repo.enqueueAlert(alert);

    expect(rootOutboxCreate).toHaveBeenCalledWith({
      data: {
        id: alert.id,
        type: alert.type,
        aggregateId: alert.aggregateId,
        payload: alert.payload,
      },
    });
  });

  it('untrustMany deletes only matching deviceIds for user and skips empty list', async () => {
    await repo.untrustMany('user-1', []);
    expect(trustedDeviceDeleteMany).not.toHaveBeenCalled();

    await repo.untrustMany('user-1', ['dev-a', 'dev-b']);
    expect(trustedDeviceDeleteMany).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        deviceId: { in: ['dev-a', 'dev-b'] },
      },
    });
  });

  it('claims and releases inbox messages atomically', async () => {
    executeRaw.mockResolvedValueOnce(1).mockResolvedValueOnce(0);

    await expect(
      repo.claimAlertInbox('auth.new-device-alert-email', 'evt-1'),
    ).resolves.toBe(true);
    await expect(
      repo.claimAlertInbox('auth.new-device-alert-email', 'evt-1'),
    ).resolves.toBe(false);

    await repo.releaseAlertInbox('auth.new-device-alert-email', 'evt-1');
    expect(inboxDeleteMany).toHaveBeenCalledWith({
      where: { source: 'auth.new-device-alert-email', messageId: 'evt-1' },
    });
  });
});
