import { Inject, Injectable } from '@nestjs/common';
import { Permission } from '@/core/index.js';
import {
  NOTIFICATION_RECIPIENT_PORT,
  NotificationCategory,
  NotificationScope,
  NotificationTargetType,
  NotificationType,
  type INotificationRecipientPort,
} from '../../domain/index.js';
import type { NotificationDispatchPlan } from './notification-event-handler.interface.js';
import { BaseNotificationHandler } from './base-notification.handler.js';
import {
  buildBaseTicketPayload,
  buildSupportCopy,
  parseTicketEventContext,
  type SupportCopyKey,
  type TicketEventContext,
} from './support-notification.templates.js';

const CLOSURE_SPECS: Record<
  'RESOLVED' | 'CLOSED',
  { type: NotificationType; copyKey: SupportCopyKey }
> = {
  RESOLVED: {
    type: NotificationType.SUPPORT_TICKET_RESOLVED,
    copyKey: 'TICKET_RESOLVED_CUSTOMER',
  },
  CLOSED: {
    type: NotificationType.SUPPORT_TICKET_CLOSED,
    copyKey: 'TICKET_CLOSED_CUSTOMER',
  },
};

@Injectable()
export class SupportNotificationHandler extends BaseNotificationHandler<TicketEventContext> {
  readonly eventNames = [
    'support.ticket_created',
    'support.customer_replied',
    'support.staff_replied',
    'support.ticket_updated',
  ] as const;

  protected readonly category = NotificationCategory.SUPPORT;
  protected readonly targetType = NotificationTargetType.SUPPORT_TICKET;

  constructor(
    @Inject(NOTIFICATION_RECIPIENT_PORT)
    private readonly recipients: INotificationRecipientPort,
  ) {
    super();
  }

  protected parseContext(
    _eventName: string,
    data: Record<string, unknown>,
  ): TicketEventContext | null {
    return parseTicketEventContext(data);
  }

  protected dispatch(
    eventId: string,
    eventName: string,
    ctx: TicketEventContext,
  ): Promise<NotificationDispatchPlan[]> | NotificationDispatchPlan[] {
    switch (eventName) {
      case 'support.ticket_created':
        return this.onTicketCreated(eventId, ctx);
      case 'support.customer_replied':
        return this.onCustomerReplied(eventId, ctx);
      case 'support.staff_replied':
        return this.onStaffReplied(eventId, ctx);
      case 'support.ticket_updated':
        return this.onTicketUpdated(eventId, ctx);
      default:
        return [];
    }
  }

  private async onTicketCreated(
    eventId: string,
    ctx: TicketEventContext,
  ): Promise<NotificationDispatchPlan[]> {
    const staffIds = await this.recipients.findActiveStaffIdsByPermission(
      Permission.SUPPORT_READ,
    );
    return this.collectPlans(
      this.directPlan({
        eventId,
        scope: NotificationScope.ADMIN,
        userIds: staffIds,
        type: NotificationType.SUPPORT_TICKET_CREATED,
        targetId: ctx.ticketId,
        copy: buildSupportCopy('TICKET_CREATED_ADMIN', ctx),
        payload: buildBaseTicketPayload(ctx, {
          status: 'OPEN',
          ...(ctx.priority ? { priority: ctx.priority } : {}),
        }) as unknown as Record<string, unknown>,
      }),
    );
  }

  private async onCustomerReplied(
    eventId: string,
    ctx: TicketEventContext,
  ): Promise<NotificationDispatchPlan[]> {
    const staffIds = ctx.assignedToId
      ? [ctx.assignedToId]
      : await this.recipients.findActiveStaffIdsByPermission(
          Permission.SUPPORT_READ,
        );

    return this.collectPlans(
      this.directPlan({
        eventId,
        scope: NotificationScope.ADMIN,
        userIds: staffIds,
        type: NotificationType.SUPPORT_CUSTOMER_REPLIED,
        targetId: ctx.ticketId,
        copy: buildSupportCopy('CUSTOMER_REPLIED_ADMIN', ctx),
        payload: buildBaseTicketPayload(ctx, {
          ...(ctx.senderName ? { senderName: ctx.senderName } : {}),
          ...(ctx.messageId ? { messageId: ctx.messageId } : {}),
          ...(ctx.preview ? { preview: ctx.preview } : {}),
        }) as unknown as Record<string, unknown>,
      }),
    );
  }

  private onStaffReplied(
    eventId: string,
    ctx: TicketEventContext,
  ): NotificationDispatchPlan[] {
    if (ctx.isInternal || !ctx.userId) return [];

    return this.collectPlans(
      this.directPlan({
        eventId,
        scope: NotificationScope.CUSTOMER,
        userIds: [ctx.userId],
        type: NotificationType.SUPPORT_STAFF_REPLIED,
        targetId: ctx.ticketId,
        copy: buildSupportCopy('STAFF_REPLIED_CUSTOMER', ctx),
        payload: buildBaseTicketPayload(ctx, {
          ...(ctx.staffName ? { senderName: ctx.staffName } : {}),
          ...(ctx.messageId ? { messageId: ctx.messageId } : {}),
          ...(ctx.preview ? { preview: ctx.preview } : {}),
        }) as unknown as Record<string, unknown>,
      }),
    );
  }

  private onTicketUpdated(
    eventId: string,
    ctx: TicketEventContext,
  ): NotificationDispatchPlan[] {
    const closureSpec =
      ctx.status &&
      ctx.status !== ctx.previousStatus &&
      (ctx.status === 'RESOLVED' || ctx.status === 'CLOSED')
        ? CLOSURE_SPECS[ctx.status]
        : undefined;

    const assignedTarget =
      ctx.assignedToId &&
      ctx.assignedToId !== ctx.previousAssignedToId &&
      ctx.assignedToId !== ctx.actorId
        ? ctx.assignedToId
        : null;

    return this.collectPlans(
      closureSpec && ctx.userId
        ? this.directPlan({
            eventId,
            scope: NotificationScope.CUSTOMER,
            userIds: [ctx.userId],
            type: closureSpec.type,
            targetId: ctx.ticketId,
            copy: buildSupportCopy(closureSpec.copyKey, ctx),
            payload: buildBaseTicketPayload(ctx, {
              status: ctx.status!,
            }) as unknown as Record<string, unknown>,
          })
        : null,
      assignedTarget
        ? this.directPlan({
            eventId,
            scope: NotificationScope.ADMIN,
            userIds: [assignedTarget],
            type: NotificationType.SUPPORT_TICKET_ASSIGNED,
            targetId: ctx.ticketId,
            copy: buildSupportCopy('TICKET_ASSIGNED_ADMIN', ctx),
            payload: buildBaseTicketPayload(
              ctx,
              ctx.status ? { status: ctx.status } : undefined,
            ) as unknown as Record<string, unknown>,
          })
        : null,
    );
  }
}
