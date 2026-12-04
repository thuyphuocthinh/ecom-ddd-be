import { StringUtil } from '@/core/index.js';
import type { SupportTicketNotificationPayload } from '../../domain/index.js';
import type { NotificationCopy } from './base-notification.handler.js';

export interface TicketEventContext {
  ticketId: string;
  ticketCode: string;
  userId: string | null;
  subject?: string;
  priority?: string;
  senderName?: string;
  staffName?: string;
  messageId?: string;
  preview?: string;
  previousStatus: string | null;
  status: string | null;
  previousAssignedToId: string | null;
  assignedToId: string | null;
  actorId: string | null;
  isInternal: boolean;
}

/** Parse toàn bộ biến Support Ticket đúng 1 lần ở cửa vào handler. */
export function parseTicketEventContext(
  data: Record<string, unknown>,
): TicketEventContext | null {
  const ticketId = StringUtil.nonEmpty(data.ticketId);
  const ticketCode = StringUtil.nonEmpty(data.ticketCode);
  if (!ticketId || !ticketCode) return null;

  return {
    ticketId,
    ticketCode,
    userId: StringUtil.nonEmpty(data.userId),
    subject: StringUtil.nonEmpty(data.subject) ?? undefined,
    priority: StringUtil.nonEmpty(data.priority) ?? undefined,
    senderName: StringUtil.nonEmpty(data.senderName) ?? undefined,
    staffName: StringUtil.nonEmpty(data.staffName) ?? undefined,
    messageId: StringUtil.nonEmpty(data.messageId) ?? undefined,
    preview: StringUtil.nonEmpty(data.preview) ?? undefined,
    previousStatus: StringUtil.nonEmpty(data.previousStatus),
    status: StringUtil.nonEmpty(data.status),
    previousAssignedToId: StringUtil.nonEmpty(data.previousAssignedToId),
    assignedToId: StringUtil.nonEmpty(data.assignedToId),
    actorId: StringUtil.nonEmpty(data.actorId),
    isInternal: data.isInternal === true,
  };
}

export function buildBaseTicketPayload(
  ctx: TicketEventContext,
  extra: Partial<SupportTicketNotificationPayload> = {},
): SupportTicketNotificationPayload {
  return {
    ticketCode: ctx.ticketCode,
    ...(ctx.subject ? { subject: ctx.subject } : {}),
    ...extra,
  };
}

export type SupportCopyKey =
  | 'TICKET_CREATED_ADMIN'
  | 'CUSTOMER_REPLIED_ADMIN'
  | 'STAFF_REPLIED_CUSTOMER'
  | 'TICKET_RESOLVED_CUSTOMER'
  | 'TICKET_CLOSED_CUSTOMER'
  | 'TICKET_ASSIGNED_ADMIN';

const SUPPORT_COPY_BUILDERS: Record<
  SupportCopyKey,
  (ctx: TicketEventContext) => NotificationCopy
> = {
  TICKET_CREATED_ADMIN: (ctx) => ({
    title: `Yêu cầu hỗ trợ mới #${ctx.ticketCode}`,
    body: ctx.subject
      ? `Phiếu #${ctx.ticketCode}: ${ctx.subject}`
      : `Có yêu cầu hỗ trợ mới #${ctx.ticketCode} cần tiếp nhận.`,
  }),
  CUSTOMER_REPLIED_ADMIN: (ctx) => ({
    title: `Khách hàng phản hồi #${ctx.ticketCode}`,
    body:
      ctx.preview ??
      `${ctx.senderName ?? 'Khách hàng'} vừa gửi phản hồi mới cho phiếu #${ctx.ticketCode}.`,
  }),
  STAFF_REPLIED_CUSTOMER: (ctx) => ({
    title: `CSKH đã phản hồi #${ctx.ticketCode}`,
    body:
      ctx.preview ??
      `${ctx.staffName ?? 'Nhân viên CSKH'} đã phản hồi yêu cầu #${ctx.ticketCode} của bạn.`,
  }),
  TICKET_RESOLVED_CUSTOMER: (ctx) => ({
    title: `Yêu cầu #${ctx.ticketCode} đã được giải quyết`,
    body: `Phiếu hỗ trợ #${ctx.ticketCode} đã được xử lý xong.`,
  }),
  TICKET_CLOSED_CUSTOMER: (ctx) => ({
    title: `Yêu cầu #${ctx.ticketCode} đã đóng`,
    body: `Phiếu hỗ trợ #${ctx.ticketCode} đã chuyển sang trạng thái đóng.`,
  }),
  TICKET_ASSIGNED_ADMIN: (ctx) => ({
    title: `Bạn được phân công phiếu #${ctx.ticketCode}`,
    body: ctx.subject
      ? `Phiếu hỗ trợ #${ctx.ticketCode}: ${ctx.subject}`
      : `Phiếu hỗ trợ #${ctx.ticketCode} vừa được phân công cho bạn.`,
  }),
};

export function buildSupportCopy(
  key: SupportCopyKey,
  ctx: TicketEventContext,
): NotificationCopy {
  return SUPPORT_COPY_BUILDERS[key](ctx);
}
