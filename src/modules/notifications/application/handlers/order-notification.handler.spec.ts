import { describe, expect, it, vi } from 'vitest';
import { Permission, type IntegrationEvent } from '@/core/index.js';
import {
  NotificationCategory,
  NotificationScope,
  NotificationTargetType,
  NotificationType,
  type INotificationRecipientPort,
} from '../../domain/index.js';
import { NotificationHandlerRegistry } from './notification-handler.registry.js';
import { OrderNotificationHandler } from './order-notification.handler.js';
import { PaymentNotificationHandler } from './payment-notification.handler.js';

function makeEvent(
  name: string,
  data: Record<string, unknown>,
  id = 'evt-1',
): IntegrationEvent {
  return {
    id,
    name,
    occurredAt: new Date('2026-12-03T10:00:00.000Z'),
    data,
  };
}

describe('OrderNotificationHandler & NotificationHandlerRegistry', () => {
  function buildHandler() {
    const recipients = {
      findActiveStaffIdsByPermission: vi.fn(async () => ['staff-1', 'staff-2']),
      findOrderOwnerId: vi.fn<INotificationRecipientPort['findOrderOwnerId']>(
        async () => 'cust-1',
      ),
      listActiveCustomerIdsBatch: vi.fn(async () => []),
      claimInboxMessage: vi.fn(async () => true),
      releaseInboxMessage: vi.fn(async () => undefined),
    } satisfies INotificationRecipientPort;

    return {
      recipients,
      handler: new OrderNotificationHandler(recipients),
      paymentHandler: new PaymentNotificationHandler(recipients),
    };
  }

  it('registers all domain handlers in NotificationHandlerRegistry and throws on duplicate event names', () => {
    const { handler, paymentHandler } = buildHandler();
    const registry = new NotificationHandlerRegistry([handler, paymentHandler]);

    expect(registry.get('order.created')).toBe(handler);
    expect(registry.get('order.status_changed')).toBe(handler);
    expect(registry.get('payment.succeeded')).toBe(paymentHandler);
    expect(registry.get('payment.refunded')).toBe(paymentHandler);
    expect(() => new NotificationHandlerRegistry([handler, handler])).toThrow(
      /Duplicate notification handler/,
    );
  });

  it('handles order.created for both CUSTOMER and ADMIN staff with orders:read', async () => {
    const { handler, recipients } = buildHandler();

    const plans = await handler.handle(
      makeEvent('order.created', {
        orderId: 'ord_123456',
        userId: 'cust-1',
        paymentMethod: 'ONLINE',
        total: 450000,
      }),
    );

    expect(recipients.findActiveStaffIdsByPermission).toHaveBeenCalledWith(
      Permission.ORDERS_READ,
    );
    expect(plans).toHaveLength(2);

    const customerPlan = plans[0];
    expect(customerPlan.mode).toBe('DIRECT');
    if (customerPlan.mode === 'DIRECT') {
      expect(customerPlan.userIds).toEqual(['cust-1']);
      expect(customerPlan.template).toMatchObject({
        scope: NotificationScope.CUSTOMER,
        category: NotificationCategory.ORDER,
        type: NotificationType.ORDER_CREATED,
        targetType: NotificationTargetType.ORDER,
        targetId: 'ord_123456',
        dedupeKey: 'evt-1:CUSTOMER',
        payload: {
          orderStatus: 'PENDING',
          paymentMethod: 'ONLINE',
          total: 450000,
        },
      });
    }

    const adminPlan = plans[1];
    if (adminPlan.mode === 'DIRECT') {
      expect(adminPlan.userIds).toEqual(['staff-1', 'staff-2']);
      expect(adminPlan.template.scope).toBe(NotificationScope.ADMIN);
      expect(adminPlan.template.dedupeKey).toBe('evt-1:ADMIN');
    }
  });

  it('skips duplicate-prone order.status_changed transitions and payment.expired', async () => {
    const { handler, paymentHandler } = buildHandler();

    const skippedOrderEvents = [
      makeEvent('order.status_changed', {
        orderId: 'ord_1',
        userId: 'cust-1',
        from: 'PENDING',
        to: 'PAYMENT_PROCESSING',
      }),
      makeEvent('order.status_changed', {
        orderId: 'ord_1',
        userId: 'cust-1',
        from: 'PAYMENT_PROCESSING',
        to: 'CONFIRMED',
      }),
      makeEvent('order.status_changed', {
        orderId: 'ord_1',
        userId: 'cust-1',
        from: 'CONFIRMED',
        to: 'SHIPPING',
      }),
      makeEvent('order.status_changed', {
        orderId: 'ord_1',
        userId: 'cust-1',
        from: 'SHIPPING',
        to: 'DELIVERED',
      }),
    ];

    for (const evt of skippedOrderEvents) {
      expect(await handler.handle(evt)).toEqual([]);
    }

    expect(
      await paymentHandler.handle(
        makeEvent('payment.expired', {
          paymentId: 'pay_1',
          orderId: 'ord_1',
          amount: 100000,
        }),
      ),
    ).toEqual([]);
  });

  it('merges COD confirmation into order.created and skips duplicate PENDING -> CONFIRMED', async () => {
    const { handler } = buildHandler();

    const createdPlans = await handler.handle(
      makeEvent('order.created', {
        orderId: 'ord_cod_1',
        userId: 'cust-1',
        paymentMethod: 'COD',
        total: 250000,
      }),
    );
    expect(createdPlans).toHaveLength(2);
    expect(createdPlans[0].template).toMatchObject({
      type: NotificationType.ORDER_CREATED,
      payload: {
        orderStatus: 'CONFIRMED',
        paymentMethod: 'COD',
        total: 250000,
      },
    });
    expect(createdPlans[0].template.body).toContain('đã được đặt và xác nhận');

    const codConfirmed = await handler.handle(
      makeEvent('order.status_changed', {
        orderId: 'ord_cod_1',
        userId: 'cust-1',
        from: 'PENDING',
        to: 'CONFIRMED',
      }),
    );
    expect(codConfirmed).toEqual([]);
  });

  it('handles CANCELLED and EXPIRED transitions correctly', async () => {
    const { handler } = buildHandler();

    const cancelled = await handler.handle(
      makeEvent('order.status_changed', {
        orderId: 'ord_1',
        userId: 'cust-1',
        from: 'CONFIRMED',
        to: 'CANCELLED',
      }),
    );
    expect(cancelled).toHaveLength(2);
    expect(cancelled.map((p) => p.template.scope)).toEqual([
      NotificationScope.CUSTOMER,
      NotificationScope.ADMIN,
    ]);

    const expired = await handler.handle(
      makeEvent('order.status_changed', {
        orderId: 'ord_1',
        userId: 'cust-1',
        from: 'PENDING',
        to: 'EXPIRED',
      }),
    );
    expect(expired).toHaveLength(1);
    expect(expired[0].template.type).toBe(NotificationType.ORDER_EXPIRED);
  });

  it('includes carrier and trackingCode in order.shipped payload', async () => {
    const { handler } = buildHandler();

    const plans = await handler.handle(
      makeEvent('order.shipped', {
        orderId: 'ord_ship_1',
        userId: 'cust-1',
        carrier: 'GHN',
        trackingCode: 'GHN889911',
      }),
    );

    expect(plans).toHaveLength(1);
    expect(plans[0].template.type).toBe(NotificationType.ORDER_SHIPPING);
    expect(plans[0].template.payload).toEqual({
      orderStatus: 'SHIPPING',
      carrier: 'GHN',
      trackingCode: 'GHN889911',
    });
  });

  it('looks up order owner for payment.succeeded, payment.failed, and payment.refunded', async () => {
    const { paymentHandler, recipients } = buildHandler();

    const succeeded = await paymentHandler.handle(
      makeEvent('payment.succeeded', {
        paymentId: 'pay_1',
        orderId: 'ord_99',
        amount: 250000,
      }),
    );
    expect(recipients.findOrderOwnerId).toHaveBeenCalledWith('ord_99');
    expect(succeeded).toHaveLength(2);
    expect(succeeded[0].template.type).toBe(NotificationType.PAYMENT_SUCCEEDED);
    expect(succeeded[0].template.dedupeKey).toBe('evt-1:CUSTOMER');
    expect(succeeded[1].template.dedupeKey).toBe('evt-1:ADMIN');
    expect(succeeded[0].template.payload).toEqual({
      orderStatus: 'CONFIRMED',
      amount: 250000,
    });

    const failed = await paymentHandler.handle(
      makeEvent('payment.failed', {
        paymentId: 'pay_2',
        orderId: 'ord_99',
        amount: 250000,
      }),
    );
    expect(failed).toHaveLength(1);
    expect(failed[0].template.scope).toBe(NotificationScope.CUSTOMER);
    expect(failed[0].template.type).toBe(NotificationType.PAYMENT_FAILED);
    expect(failed[0].template.payload).toEqual({ amount: 250000 });

    const refunded = await paymentHandler.handle(
      makeEvent('payment.refunded', {
        paymentId: 'pay_3',
        orderId: 'ord_99',
        amount: 250000,
      }),
    );
    expect(refunded).toHaveLength(2);
    expect(refunded[0].template.type).toBe(NotificationType.PAYMENT_REFUNDED);

    recipients.findOrderOwnerId.mockResolvedValueOnce(null);
    const ownerMissing = await paymentHandler.handle(
      makeEvent('payment.failed', { orderId: 'ord_404', amount: 100000 }),
    );
    expect(ownerMissing).toEqual([]);

    const expired = await paymentHandler.handle(
      makeEvent('payment.expired', { orderId: 'ord_99', amount: 250000 }),
    );
    expect(expired).toEqual([]);
  });

  it('ignores malformed events with missing orderId, userId, or non-object data', async () => {
    const { handler, paymentHandler } = buildHandler();

    expect(
      await handler.handle({
        id: 'evt-null',
        name: 'order.created',
        occurredAt: new Date(),
        data: null as unknown as Record<string, unknown>,
      }),
    ).toEqual([]);
    expect(
      await handler.handle(
        makeEvent('order.created', { orderId: 'ord-no-user' }),
      ),
    ).toEqual([]);
    expect(
      await handler.handle(
        makeEvent('order.delivered', { orderId: 'ord_1', userId: 'cust-1' }),
      ),
    ).toHaveLength(1);
    expect(
      await paymentHandler.handle(makeEvent('payment.succeeded', {})),
    ).toEqual([]);
  });
});
