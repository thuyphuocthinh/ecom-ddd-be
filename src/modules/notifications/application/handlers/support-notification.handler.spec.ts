import { describe, expect, it, vi } from 'vitest';
import { Permission, type IntegrationEvent } from '@/core/index.js';
import {
  NotificationCategory,
  NotificationScope,
  NotificationTargetType,
  NotificationType,
  type INotificationRecipientPort,
} from '../../domain/index.js';
import { SupportNotificationHandler } from './support-notification.handler.js';

function makeEvent(
  name: string,
  data: Record<string, unknown>,
  id = 'evt-sup-1',
): IntegrationEvent {
  return {
    id,
    name,
    occurredAt: new Date('2026-12-03T10:00:00.000Z'),
    data,
  };
}

describe('SupportNotificationHandler', () => {
  function buildHandler() {
    const recipients = {
      findActiveStaffIdsByPermission: vi.fn(async () => ['cskh-1', 'cskh-2']),
      findOrderOwnerId: vi.fn(async () => null),
      listActiveCustomerIdsBatch: vi.fn(async () => []),
      claimInboxMessage: vi.fn(async () => true),
      releaseInboxMessage: vi.fn(async () => undefined),
    } satisfies INotificationRecipientPort;

    return {
      recipients,
      handler: new SupportNotificationHandler(recipients),
    };
  }

  it('notifies staff with support:read on support.ticket_created', async () => {
    const { handler, recipients } = buildHandler();

    const plans = await handler.handle(
      makeEvent('support.ticket_created', {
        ticketId: 'tkt_1',
        ticketCode: 'TK-ABC123',
        userId: 'cust-1',
        subject: 'Đơn thiếu hàng',
        priority: 'HIGH',
      }),
    );

    expect(recipients.findActiveStaffIdsByPermission).toHaveBeenCalledWith(
      Permission.SUPPORT_READ,
    );
    expect(plans).toHaveLength(1);
    const plan = plans[0];
    if (plan.mode === 'DIRECT') {
      expect(plan.userIds).toEqual(['cskh-1', 'cskh-2']);
      expect(plan.template).toMatchObject({
        scope: NotificationScope.ADMIN,
        category: NotificationCategory.SUPPORT,
        type: NotificationType.SUPPORT_TICKET_CREATED,
        targetType: NotificationTargetType.SUPPORT_TICKET,
        targetId: 'tkt_1',
        payload: {
          ticketCode: 'TK-ABC123',
          subject: 'Đơn thiếu hàng',
          priority: 'HIGH',
          status: 'OPEN',
        },
      });
    }
  });

  it('routes support.customer_replied only to assignedToId when assigned, otherwise all support:read staff', async () => {
    const { handler, recipients } = buildHandler();

    const assignedPlans = await handler.handle(
      makeEvent('support.customer_replied', {
        ticketId: 'tkt_1',
        ticketCode: 'TK-ABC123',
        userId: 'cust-1',
        assignedToId: 'cskh-9',
        subject: 'Đơn thiếu hàng',
        senderName: 'Nguyễn Văn A',
        messageId: 'tmsg_2',
        preview: 'Shop kiểm tra giúp em',
      }),
    );
    expect(recipients.findActiveStaffIdsByPermission).not.toHaveBeenCalled();
    expect(assignedPlans).toHaveLength(1);
    if (assignedPlans[0].mode === 'DIRECT') {
      expect(assignedPlans[0].userIds).toEqual(['cskh-9']);
    }

    const unassignedPlans = await handler.handle(
      makeEvent('support.customer_replied', {
        ticketId: 'tkt_1',
        ticketCode: 'TK-ABC123',
        userId: 'cust-1',
        assignedToId: null,
        senderName: 'Nguyễn Văn A',
      }),
    );
    expect(recipients.findActiveStaffIdsByPermission).toHaveBeenCalledTimes(1);
    if (unassignedPlans[0].mode === 'DIRECT') {
      expect(unassignedPlans[0].userIds).toEqual(['cskh-1', 'cskh-2']);
    }
  });

  it('never creates customer notification for internal staff notes (isInternal: true)', async () => {
    const { handler } = buildHandler();

    const internalPlans = await handler.handle(
      makeEvent('support.staff_replied', {
        ticketId: 'tkt_1',
        ticketCode: 'TK-ABC123',
        userId: 'cust-1',
        staffId: 'cskh-1',
        staffName: 'CSKH 1',
        isInternal: true,
        preview: 'Ghi chú nội bộ',
      }),
    );
    expect(internalPlans).toEqual([]);

    const publicPlans = await handler.handle(
      makeEvent('support.staff_replied', {
        ticketId: 'tkt_1',
        ticketCode: 'TK-ABC123',
        userId: 'cust-1',
        staffId: 'cskh-1',
        staffName: 'CSKH 1',
        subject: 'Đơn thiếu hàng',
        messageId: 'tmsg_3',
        preview: 'Shop đã gửi bù ạ',
      }),
    );
    expect(publicPlans).toHaveLength(1);
    if (publicPlans[0].mode === 'DIRECT') {
      expect(publicPlans[0].userIds).toEqual(['cust-1']);
      expect(publicPlans[0].template.scope).toBe(NotificationScope.CUSTOMER);
      expect(publicPlans[0].template.type).toBe(
        NotificationType.SUPPORT_STAFF_REPLIED,
      );
    }
  });

  it('notifies customer on RESOLVED/CLOSED and new assignee (when different from actorId)', async () => {
    const { handler } = buildHandler();

    const plans = await handler.handle(
      makeEvent('support.ticket_updated', {
        ticketId: 'tkt_1',
        ticketCode: 'TK-ABC123',
        userId: 'cust-1',
        subject: 'Đơn thiếu hàng',
        previousStatus: 'IN_PROGRESS',
        status: 'RESOLVED',
        previousAssignedToId: 'cskh-1',
        assignedToId: 'cskh-2',
        actorId: 'admin-1',
      }),
    );
    expect(plans).toHaveLength(2);
    expect(plans[0].template.scope).toBe(NotificationScope.CUSTOMER);
    expect(plans[0].template.type).toBe(
      NotificationType.SUPPORT_TICKET_RESOLVED,
    );
    expect(plans[1].template.scope).toBe(NotificationScope.ADMIN);
    expect(plans[1].template.type).toBe(
      NotificationType.SUPPORT_TICKET_ASSIGNED,
    );
    if (plans[1].mode === 'DIRECT') {
      expect(plans[1].userIds).toEqual(['cskh-2']);
    }

    // Self-assignment must not trigger assignment notification
    const selfAssign = await handler.handle(
      makeEvent('support.ticket_updated', {
        ticketId: 'tkt_1',
        ticketCode: 'TK-ABC123',
        userId: 'cust-1',
        previousStatus: 'IN_PROGRESS',
        status: 'IN_PROGRESS',
        previousAssignedToId: null,
        assignedToId: 'cskh-2',
        actorId: 'cskh-2',
      }),
    );
    expect(selfAssign).toEqual([]);

    const closed = await handler.handle(
      makeEvent('support.ticket_updated', {
        ticketId: 'tkt_1',
        ticketCode: 'TK-ABC123',
        userId: 'cust-1',
        previousStatus: 'RESOLVED',
        status: 'CLOSED',
      }),
    );
    expect(closed).toHaveLength(1);
    expect(closed[0].template.type).toBe(
      NotificationType.SUPPORT_TICKET_CLOSED,
    );
    expect(closed[0].template.dedupeKey).toBe('evt-sup-1:CUSTOMER');

    expect(
      await handler.handle(
        makeEvent('support.ticket_created', { ticketId: 'tkt_1' }),
      ),
    ).toEqual([]);
  });
});
