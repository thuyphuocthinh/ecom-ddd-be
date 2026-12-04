import { randomUUID } from 'node:crypto';
import type {
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
} from '../support-ticket.enums.js';

export interface SupportOutboxEventDraft {
  id: string;
  type: string;
  aggregateId: string;
  payload: Record<string, unknown>;
}

export const SUPPORT_TICKET_CREATED = 'support.ticket_created';
export const SUPPORT_CUSTOMER_REPLIED = 'support.customer_replied';
export const SUPPORT_STAFF_REPLIED = 'support.staff_replied';
export const SUPPORT_TICKET_UPDATED = 'support.ticket_updated';

const PREVIEW_MAX_LENGTH = 120;

export function truncatePreview(body: string): string {
  const normalized = body.replace(/\s+/g, ' ').trim();
  if (normalized.length <= PREVIEW_MAX_LENGTH) return normalized;
  return `${normalized.slice(0, PREVIEW_MAX_LENGTH - 1)}…`;
}

export function supportTicketCreatedEvent(params: {
  ticketId: string;
  ticketCode: string;
  userId: string;
  subject: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  orderId: string | null;
}): SupportOutboxEventDraft {
  return {
    id: randomUUID(),
    type: SUPPORT_TICKET_CREATED,
    aggregateId: params.ticketId,
    payload: {
      ticketId: params.ticketId,
      ticketCode: params.ticketCode,
      userId: params.userId,
      subject: params.subject,
      category: params.category,
      priority: params.priority,
      orderId: params.orderId,
    },
  };
}

export function supportCustomerRepliedEvent(params: {
  ticketId: string;
  ticketCode: string;
  userId: string;
  assignedToId: string | null;
  subject: string;
  senderName: string;
  messageId: string;
  body: string;
}): SupportOutboxEventDraft {
  return {
    id: randomUUID(),
    type: SUPPORT_CUSTOMER_REPLIED,
    aggregateId: params.ticketId,
    payload: {
      ticketId: params.ticketId,
      ticketCode: params.ticketCode,
      userId: params.userId,
      assignedToId: params.assignedToId,
      subject: params.subject,
      senderName: params.senderName,
      messageId: params.messageId,
      preview: truncatePreview(params.body),
    },
  };
}

export function supportStaffRepliedEvent(params: {
  ticketId: string;
  ticketCode: string;
  userId: string;
  staffId: string;
  staffName: string;
  subject: string;
  messageId: string;
  body: string;
}): SupportOutboxEventDraft {
  return {
    id: randomUUID(),
    type: SUPPORT_STAFF_REPLIED,
    aggregateId: params.ticketId,
    payload: {
      ticketId: params.ticketId,
      ticketCode: params.ticketCode,
      userId: params.userId,
      staffId: params.staffId,
      staffName: params.staffName,
      subject: params.subject,
      messageId: params.messageId,
      preview: truncatePreview(params.body),
    },
  };
}

export function supportTicketUpdatedEvent(params: {
  ticketId: string;
  ticketCode: string;
  userId: string;
  subject: string;
  previousStatus: SupportTicketStatus;
  status: SupportTicketStatus;
  previousAssignedToId: string | null;
  assignedToId: string | null;
  actorId: string | null;
}): SupportOutboxEventDraft {
  return {
    id: randomUUID(),
    type: SUPPORT_TICKET_UPDATED,
    aggregateId: params.ticketId,
    payload: {
      ticketId: params.ticketId,
      ticketCode: params.ticketCode,
      userId: params.userId,
      subject: params.subject,
      previousStatus: params.previousStatus,
      status: params.status,
      previousAssignedToId: params.previousAssignedToId,
      assignedToId: params.assignedToId,
      actorId: params.actorId,
    },
  };
}
