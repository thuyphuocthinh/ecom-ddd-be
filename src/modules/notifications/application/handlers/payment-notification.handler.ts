import { Inject, Injectable } from '@nestjs/common';
import { Permission } from '@/core/index.js';
import {
  NOTIFICATION_RECIPIENT_PORT,
  NotificationCategory,
  NotificationScope,
  NotificationTargetType,
  NotificationType,
  type INotificationRecipientPort,
  type OrderNotificationPayload,
} from '../../domain/index.js';
import type { NotificationDispatchPlan } from './notification-event-handler.interface.js';
import { BaseNotificationHandler } from './base-notification.handler.js';
import {
  buildOrderCopy,
  parseOrderEventContext,
  type OrderCopyKey,
  type OrderEventContext,
} from './order-notification.templates.js';

interface PaymentRuleSpec {
  type: NotificationType;
  orderStatus?: string;
  customerCopy: OrderCopyKey;
  adminCopy?: OrderCopyKey;
}

const PAYMENT_EVENT_SPECS: Record<string, PaymentRuleSpec> = {
  'payment.succeeded': {
    type: NotificationType.PAYMENT_SUCCEEDED,
    orderStatus: 'CONFIRMED',
    customerCopy: 'PAYMENT_SUCCEEDED_CUSTOMER',
    adminCopy: 'PAYMENT_SUCCEEDED_ADMIN',
  },
  'payment.failed': {
    type: NotificationType.PAYMENT_FAILED,
    customerCopy: 'PAYMENT_FAILED_CUSTOMER',
  },
  'payment.refunded': {
    type: NotificationType.PAYMENT_REFUNDED,
    customerCopy: 'PAYMENT_REFUNDED_CUSTOMER',
    adminCopy: 'PAYMENT_REFUNDED_ADMIN',
  },
};

@Injectable()
export class PaymentNotificationHandler extends BaseNotificationHandler<OrderEventContext> {
  readonly eventNames = [
    'payment.succeeded',
    'payment.failed',
    'payment.refunded',
    'payment.expired',
  ] as const;

  protected readonly category = NotificationCategory.ORDER;
  protected readonly targetType = NotificationTargetType.ORDER;

  constructor(
    @Inject(NOTIFICATION_RECIPIENT_PORT)
    private readonly recipients: INotificationRecipientPort,
  ) {
    super();
  }

  protected parseContext(
    eventName: string,
    data: Record<string, unknown>,
  ): OrderEventContext | null {
    if (!PAYMENT_EVENT_SPECS[eventName]) return null;
    return parseOrderEventContext(data);
  }

  protected async dispatch(
    eventId: string,
    eventName: string,
    ctx: OrderEventContext,
  ): Promise<NotificationDispatchPlan[]> {
    const spec = PAYMENT_EVENT_SPECS[eventName];
    if (!spec) return [];

    const payload: OrderNotificationPayload = {
      ...(spec.orderStatus ? { orderStatus: spec.orderStatus } : {}),
      ...(ctx.amount !== undefined ? { amount: ctx.amount } : {}),
    };

    const [userId, staffIds] = await Promise.all([
      this.recipients.findOrderOwnerId(ctx.orderId),
      spec.adminCopy
        ? this.recipients.findActiveStaffIdsByPermission(Permission.ORDERS_READ)
        : Promise.resolve([]),
    ]);

    return this.collectPlans(
      userId
        ? this.directPlan({
            eventId,
            scope: NotificationScope.CUSTOMER,
            userIds: [userId],
            type: spec.type,
            targetId: ctx.orderId,
            copy: buildOrderCopy(spec.customerCopy, ctx),
            payload: payload as Record<string, unknown>,
          })
        : null,
      spec.adminCopy
        ? this.directPlan({
            eventId,
            scope: NotificationScope.ADMIN,
            userIds: staffIds,
            type: spec.type,
            targetId: ctx.orderId,
            copy: buildOrderCopy(spec.adminCopy, ctx),
            payload: payload as Record<string, unknown>,
          })
        : null,
    );
  }
}
