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

interface StatusChangeSpec {
  orderStatus: string;
  customerType: NotificationType;
  customerCopy: OrderCopyKey;
  adminCopy?: OrderCopyKey;
}

const ORDER_STATUS_CHANGE_SPECS: Record<string, StatusChangeSpec> = {
  CANCELLED: {
    orderStatus: 'CANCELLED',
    customerType: NotificationType.ORDER_CANCELLED,
    customerCopy: 'ORDER_CANCELLED_CUSTOMER',
    adminCopy: 'ORDER_CANCELLED_ADMIN',
  },
  EXPIRED: {
    orderStatus: 'EXPIRED',
    customerType: NotificationType.ORDER_EXPIRED,
    customerCopy: 'ORDER_EXPIRED_CUSTOMER',
  },
};

type AuthenticatedOrderContext = OrderEventContext & { userId: string };

@Injectable()
export class OrderNotificationHandler extends BaseNotificationHandler<AuthenticatedOrderContext> {
  readonly eventNames = [
    'order.created',
    'order.status_changed',
    'order.shipped',
    'order.delivered',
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
    _eventName: string,
    data: Record<string, unknown>,
  ): AuthenticatedOrderContext | null {
    const ctx = parseOrderEventContext(data);
    if (!ctx?.userId) return null;
    return { ...ctx, userId: ctx.userId };
  }

  protected dispatch(
    eventId: string,
    eventName: string,
    ctx: AuthenticatedOrderContext,
  ): Promise<NotificationDispatchPlan[]> | NotificationDispatchPlan[] {
    switch (eventName) {
      case 'order.created':
        return this.onCreated(eventId, ctx);
      case 'order.status_changed':
        return this.onStatusChanged(eventId, ctx);
      case 'order.shipped':
        return this.onShipped(eventId, ctx);
      case 'order.delivered':
        return this.onDelivered(eventId, ctx);
      default:
        return [];
    }
  }

  private async onCreated(
    eventId: string,
    ctx: AuthenticatedOrderContext,
  ): Promise<NotificationDispatchPlan[]> {
    const isCod = ctx.paymentMethod === 'COD';
    const payload: OrderNotificationPayload = {
      orderStatus: isCod ? 'CONFIRMED' : 'PENDING',
      ...(ctx.paymentMethod ? { paymentMethod: ctx.paymentMethod } : {}),
      ...(ctx.total !== undefined ? { total: ctx.total } : {}),
    };
    const staffIds = await this.recipients.findActiveStaffIdsByPermission(
      Permission.ORDERS_READ,
    );

    return this.collectPlans(
      this.directPlan({
        eventId,
        scope: NotificationScope.CUSTOMER,
        userIds: [ctx.userId],
        type: NotificationType.ORDER_CREATED,
        targetId: ctx.orderId,
        copy: buildOrderCopy('ORDER_CREATED_CUSTOMER', ctx),
        payload: payload as Record<string, unknown>,
      }),
      this.directPlan({
        eventId,
        scope: NotificationScope.ADMIN,
        userIds: staffIds,
        type: NotificationType.ORDER_CREATED,
        targetId: ctx.orderId,
        copy: buildOrderCopy('ORDER_CREATED_ADMIN', ctx),
        payload: payload as Record<string, unknown>,
      }),
    );
  }

  private async onStatusChanged(
    eventId: string,
    ctx: AuthenticatedOrderContext,
  ): Promise<NotificationDispatchPlan[]> {
    // Bỏ qua PENDING->CONFIRMED (COD gộp ở order.created), PAYMENT_PROCESSING, ONLINE->CONFIRMED, SHIPPING, DELIVERED
    const spec = ctx.to ? ORDER_STATUS_CHANGE_SPECS[ctx.to] : undefined;
    if (!spec) return [];

    const payload: Record<string, unknown> = { orderStatus: spec.orderStatus };
    const staffIds = spec.adminCopy
      ? await this.recipients.findActiveStaffIdsByPermission(
          Permission.ORDERS_READ,
        )
      : [];

    return this.collectPlans(
      this.directPlan({
        eventId,
        scope: NotificationScope.CUSTOMER,
        userIds: [ctx.userId],
        type: spec.customerType,
        targetId: ctx.orderId,
        copy: buildOrderCopy(spec.customerCopy, ctx),
        payload,
      }),
      spec.adminCopy
        ? this.directPlan({
            eventId,
            scope: NotificationScope.ADMIN,
            userIds: staffIds,
            type: spec.customerType,
            targetId: ctx.orderId,
            copy: buildOrderCopy(spec.adminCopy, ctx),
            payload,
          })
        : null,
    );
  }

  private onShipped(
    eventId: string,
    ctx: AuthenticatedOrderContext,
  ): NotificationDispatchPlan[] {
    const payload: OrderNotificationPayload = {
      orderStatus: 'SHIPPING',
      ...(ctx.carrier ? { carrier: ctx.carrier } : {}),
      ...(ctx.trackingCode ? { trackingCode: ctx.trackingCode } : {}),
    };
    return this.collectPlans(
      this.directPlan({
        eventId,
        scope: NotificationScope.CUSTOMER,
        userIds: [ctx.userId],
        type: NotificationType.ORDER_SHIPPING,
        targetId: ctx.orderId,
        copy: buildOrderCopy('ORDER_SHIPPING_CUSTOMER', ctx),
        payload: payload as Record<string, unknown>,
      }),
    );
  }

  private onDelivered(
    eventId: string,
    ctx: AuthenticatedOrderContext,
  ): NotificationDispatchPlan[] {
    return this.collectPlans(
      this.directPlan({
        eventId,
        scope: NotificationScope.CUSTOMER,
        userIds: [ctx.userId],
        type: NotificationType.ORDER_DELIVERED,
        targetId: ctx.orderId,
        copy: buildOrderCopy('ORDER_DELIVERED_CUSTOMER', ctx),
        payload: { orderStatus: 'DELIVERED' },
      }),
    );
  }
}
