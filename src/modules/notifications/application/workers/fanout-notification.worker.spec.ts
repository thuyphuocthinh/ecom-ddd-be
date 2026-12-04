import { describe, expect, it, vi } from 'vitest';
import type { IJobQueue, IWebSocketDispatcher } from '@/core/index.js';
import {
  Notification,
  NotificationCategory,
  NotificationScope,
  NotificationTargetType,
  NotificationType,
  type INotificationRecipientPort,
  type INotificationRepository,
} from '../../domain/index.js';
import { FANOUT_NOTIFICATION_JOB } from '../jobs/notification-jobs.js';
import { FanoutNotificationWorker } from './fanout-notification.worker.js';

describe('FanoutNotificationWorker', () => {
  const template = {
    scope: NotificationScope.CUSTOMER,
    category: NotificationCategory.VOUCHER,
    type: NotificationType.VOUCHER_PUBLISHED,
    targetType: NotificationTargetType.VOUCHER,
    targetId: 'vou_1',
    title: 'Mã giảm giá mới: SALE20',
    body: 'Giảm 20%',
    payload: { voucherCode: 'SALE20' },
    dedupeKey: 'evt-vou:CUSTOMER',
  };

  it('chains next cursor batch while full batchSize is returned and stops on partial tail batch', async () => {
    const jobs = {
      enqueue: vi.fn(async () => undefined),
      register: vi.fn(),
    } satisfies IJobQueue;

    const recipients = {
      findActiveStaffIdsByPermission: vi.fn(async () => []),
      findOrderOwnerId: vi.fn(async () => null),
      listActiveCustomerIdsBatch: vi
        .fn()
        .mockResolvedValueOnce(['u-1', 'u-2'])
        .mockResolvedValueOnce(['u-3']),
      claimInboxMessage: vi.fn(async () => true),
      releaseInboxMessage: vi.fn(async () => undefined),
    } satisfies INotificationRecipientPort;

    const repo = {
      insertManyReturningInserted: vi.fn(async (drafts) =>
        drafts.map((d) =>
          Notification.reconstitute({
            ...d,
            readAt: null,
            createdAt: new Date(),
          }),
        ),
      ),
      listByUserKeyset: vi.fn(),
      countUnread: vi.fn(),
      markRead: vi.fn(),
      markAllRead: vi.fn(),
    } satisfies INotificationRepository;

    const ws = {
      emitToRoom: vi.fn(),
      emitToRooms: vi.fn(),
      emitToUser: vi.fn(),
      emitToUsers: vi.fn(),
      emitToPermission: vi.fn(),
    } satisfies IWebSocketDispatcher;

    const worker = new FanoutNotificationWorker(jobs, recipients, repo, ws);

    // Batch 1: returns 2 (== batchSize), must enqueue next batch with afterUserId = 'u-2'
    await worker.handle({
      afterUserId: null,
      batchSize: 2,
      template,
    });

    expect(recipients.listActiveCustomerIdsBatch).toHaveBeenCalledWith({
      afterUserId: null,
      limit: 2,
    });
    expect(ws.emitToUser).toHaveBeenCalledTimes(2);
    expect(jobs.enqueue).toHaveBeenCalledTimes(1);
    expect(jobs.enqueue).toHaveBeenCalledWith(FANOUT_NOTIFICATION_JOB, {
      afterUserId: 'u-2',
      batchSize: 2,
      template,
    });

    // Batch 2: returns 1 (< batchSize), must NOT enqueue further
    await worker.handle({
      afterUserId: 'u-2',
      batchSize: 2,
      template,
    });
    expect(ws.emitToUser).toHaveBeenCalledTimes(3);
    expect(jobs.enqueue).toHaveBeenCalledTimes(1);
  });
});
