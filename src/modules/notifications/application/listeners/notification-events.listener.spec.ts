import { describe, expect, it, vi } from 'vitest';
import type { IEventBus, IJobQueue, IntegrationEvent } from '@/core/index.js';
import {
  NotificationCategory,
  NotificationScope,
  NotificationTargetType,
  NotificationType,
  type INotificationRecipientPort,
} from '../../domain/index.js';
import type { INotificationEventHandler } from '../handlers/notification-event-handler.interface.js';
import { NotificationHandlerRegistry } from '../handlers/notification-handler.registry.js';
import {
  DELIVER_NOTIFICATION_JOB,
  FANOUT_BATCH_SIZE,
  FANOUT_NOTIFICATION_JOB,
} from '../jobs/notification-jobs.js';
import {
  NOTIFICATION_EVENT_SUBSCRIPTIONS,
  NotificationEventsListener,
} from './notification-events.listener.js';

describe('NotificationEventsListener', () => {
  const sampleTemplate = {
    scope: NotificationScope.CUSTOMER,
    category: NotificationCategory.ORDER,
    type: NotificationType.ORDER_CREATED,
    targetType: NotificationTargetType.ORDER,
    targetId: 'ord_1',
    title: 'Đặt hàng thành công',
    body: 'Đơn hàng #ord_1 đã được tạo.',
    payload: { orderStatus: 'PENDING' },
    dedupeKey: 'evt-1:CUSTOMER',
  };

  function buildListener(overrides?: {
    claimed?: boolean;
    plans?: Awaited<ReturnType<INotificationEventHandler['handle']>>;
  }) {
    const bus = {
      publish: vi.fn(),
      subscribe: vi.fn(),
    } satisfies IEventBus;
    const jobs = {
      enqueue: vi.fn(async () => undefined),
      register: vi.fn(),
    } satisfies IJobQueue;
    const recipients = {
      findActiveStaffIdsByPermission: vi.fn(async () => []),
      findOrderOwnerId: vi.fn(async () => null),
      listActiveCustomerIdsBatch: vi.fn(async () => []),
      claimInboxMessage: vi.fn(async () => overrides?.claimed ?? true),
      releaseInboxMessage: vi.fn(async () => undefined),
    } satisfies INotificationRecipientPort;

    const handler: INotificationEventHandler = {
      eventNames: ['order.created', 'voucher.published'],
      handle: vi.fn(
        async () =>
          overrides?.plans ?? [
            { mode: 'DIRECT', userIds: ['u-1'], template: sampleTemplate },
          ],
      ),
    };
    const registry = new NotificationHandlerRegistry([handler]);
    const listener = new NotificationEventsListener(
      bus,
      jobs,
      recipients,
      registry,
    );

    return { bus, jobs, recipients, handler, listener };
  }

  it('subscribes to all 4 domain queues on module init', () => {
    const { bus, listener } = buildListener();
    listener.onModuleInit();

    expect(bus.subscribe).toHaveBeenCalledTimes(
      NOTIFICATION_EVENT_SUBSCRIPTIONS.length,
    );
    for (const sub of NOTIFICATION_EVENT_SUBSCRIPTIONS) {
      expect(bus.subscribe).toHaveBeenCalledWith(sub, expect.any(Function));
    }
  });

  it('ignores events with no registered handler without touching InboxMessage', async () => {
    const { listener, recipients, jobs } = buildListener();
    await listener.handleEvent('notifications.order-events', {
      id: 'evt-unknown',
      name: 'order.something_else',
      occurredAt: new Date(),
      data: {},
    });

    expect(recipients.claimInboxMessage).not.toHaveBeenCalled();
    expect(jobs.enqueue).not.toHaveBeenCalled();
  });

  it('skips duplicate deliveries when claimInboxMessage returns false', async () => {
    const { listener, handler, jobs } = buildListener({ claimed: false });
    await listener.handleEvent('notifications.order-events', {
      id: 'evt-dup',
      name: 'order.created',
      occurredAt: new Date(),
      data: {},
    });

    expect(handler.handle).not.toHaveBeenCalled();
    expect(jobs.enqueue).not.toHaveBeenCalled();
  });

  it('enqueues DELIVER_NOTIFICATION_JOB for DIRECT plans and FANOUT_NOTIFICATION_JOB for FANOUT_CUSTOMERS', async () => {
    const { listener, jobs } = buildListener({
      plans: [
        { mode: 'DIRECT', userIds: ['u-1', 'u-2'], template: sampleTemplate },
        { mode: 'FANOUT_CUSTOMERS', template: sampleTemplate },
      ],
    });

    const event: IntegrationEvent = {
      id: 'evt-1',
      name: 'order.created',
      occurredAt: new Date(),
      data: {},
    };
    await listener.handleEvent('notifications.order-events', event);

    expect(jobs.enqueue).toHaveBeenNthCalledWith(1, DELIVER_NOTIFICATION_JOB, {
      userIds: ['u-1', 'u-2'],
      template: sampleTemplate,
    });
    expect(jobs.enqueue).toHaveBeenNthCalledWith(2, FANOUT_NOTIFICATION_JOB, {
      afterUserId: null,
      batchSize: FANOUT_BATCH_SIZE,
      template: sampleTemplate,
    });
  });

  it('releases InboxMessage claim and rethrows when enqueue fails so broker can retry', async () => {
    const { listener, jobs, recipients } = buildListener();
    vi.mocked(jobs.enqueue).mockRejectedValueOnce(new Error('Broker down'));

    await expect(
      listener.handleEvent('notifications.order-events', {
        id: 'evt-retry-1',
        name: 'order.created',
        occurredAt: new Date(),
        data: {},
      }),
    ).rejects.toThrow('Broker down');

    expect(recipients.releaseInboxMessage).toHaveBeenCalledWith(
      'notifications.order-events',
      'evt-retry-1',
    );
  });
});
