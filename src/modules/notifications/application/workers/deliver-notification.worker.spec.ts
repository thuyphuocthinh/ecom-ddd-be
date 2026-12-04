import { describe, expect, it, vi } from 'vitest';
import type { IJobQueue, IWebSocketDispatcher } from '@/core/index.js';
import {
  Notification,
  NotificationCategory,
  NotificationScope,
  NotificationTargetType,
  NotificationType,
  type INotificationRepository,
} from '../../domain/index.js';
import { NotificationWsEvent } from '../../presentation/realtime/notification-ws.events.js';
import { DELIVER_NOTIFICATION_JOB } from '../jobs/notification-jobs.js';
import { DeliverNotificationWorker } from './deliver-notification.worker.js';

describe('DeliverNotificationWorker', () => {
  const template = {
    scope: NotificationScope.CUSTOMER,
    category: NotificationCategory.ORDER,
    type: NotificationType.ORDER_SHIPPING,
    targetType: NotificationTargetType.ORDER,
    targetId: 'ord_1',
    title: 'Đơn hàng đang trên đường giao',
    body: 'Đơn hàng #ord_1 đang giao',
    payload: { orderStatus: 'SHIPPING', carrier: 'GHN' },
    dedupeKey: 'evt-1:CUSTOMER',
  };

  function buildWorker(insertedRows: Notification[]) {
    const jobs = {
      enqueue: vi.fn(),
      register: vi.fn(),
    } satisfies IJobQueue;
    const repo = {
      insertManyReturningInserted: vi.fn(async () => insertedRows),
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

    return {
      jobs,
      repo,
      ws,
      worker: new DeliverNotificationWorker(jobs, repo, ws),
    };
  }

  it('registers DELIVER_NOTIFICATION_JOB on module init', () => {
    const { worker, jobs } = buildWorker([]);
    worker.onModuleInit();
    expect(jobs.register).toHaveBeenCalledWith(
      DELIVER_NOTIFICATION_JOB,
      expect.any(Function),
    );
  });

  it('persists deduplicated drafts and emits notification:new only for newly inserted rows', async () => {
    const createdEntity = Notification.reconstitute({
      id: 'ntf_1',
      userId: 'u-1',
      scope: NotificationScope.CUSTOMER,
      category: NotificationCategory.ORDER,
      type: NotificationType.ORDER_SHIPPING,
      targetType: NotificationTargetType.ORDER,
      targetId: 'ord_1',
      title: template.title,
      body: template.body,
      payload: template.payload,
      dedupeKey: template.dedupeKey,
      readAt: null,
      createdAt: new Date('2026-12-03T10:00:00.000Z'),
    });

    const { worker, repo, ws } = buildWorker([createdEntity]);

    await worker.handle({
      userIds: ['u-1', 'u-1', 'u-2'],
      template,
    });

    expect(repo.insertManyReturningInserted).toHaveBeenCalledTimes(1);
    const draftsArg = repo.insertManyReturningInserted.mock.calls[0][0];
    expect(draftsArg).toHaveLength(2);
    expect(draftsArg.map((d) => d.userId)).toEqual(['u-1', 'u-2']);

    // u-2 was duplicate in DB so only u-1 received WS emit
    expect(ws.emitToUser).toHaveBeenCalledTimes(1);
    expect(ws.emitToUser).toHaveBeenCalledWith('u-1', NotificationWsEvent.NEW, {
      notification: expect.objectContaining({
        id: 'ntf_1',
        scope: NotificationScope.CUSTOMER,
        targetType: NotificationTargetType.ORDER,
        targetId: 'ord_1',
      }),
    });
  });

  it('does not emit WS when DB insert throws so RabbitMQ can safely retry', async () => {
    const { worker, repo, ws } = buildWorker([]);
    repo.insertManyReturningInserted.mockRejectedValueOnce(
      new Error('DB connection lost'),
    );

    await expect(worker.handle({ userIds: ['u-1'], template })).rejects.toThrow(
      'DB connection lost',
    );
    expect(ws.emitToUser).not.toHaveBeenCalled();
  });
});
