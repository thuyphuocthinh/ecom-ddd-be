import type {
  SupportTicketPriority,
  SupportTicketStatus,
} from '../../domain/index.js';
import type { SupportTicketMessageResponse } from '../mappers/support-ticket-view.mapper.js';

export const SupportWsEvent = {
  MESSAGE_NEW: 'support:message:new',
  TICKET_UPDATED: 'support:ticket:updated',
  TICKET_CREATED: 'support:ticket:created',
  COUNTS_CHANGED: 'support:counts:changed',
} as const;

export interface SupportMessageNewPayload {
  ticketId: string;
  version: number;
  status: SupportTicketStatus;
  message: SupportTicketMessageResponse;
}

export interface SupportTicketUpdatedPayload {
  ticketId: string;
  version: number;
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  assignedToId: string | null;
}

export interface SupportTicketCreatedPayload {
  ticketId: string;
  ticketCode: string;
}

export interface SupportCountsChangedPayload {
  reason: 'CREATED' | 'REPLIED' | 'UPDATED';
}

declare module '@/core/infrastructure/websocket/websocket.events.js' {
  interface WsServerEventMap {
    [SupportWsEvent.MESSAGE_NEW]: SupportMessageNewPayload;
    [SupportWsEvent.TICKET_UPDATED]: SupportTicketUpdatedPayload;
    [SupportWsEvent.TICKET_CREATED]: SupportTicketCreatedPayload;
    [SupportWsEvent.COUNTS_CHANGED]: SupportCountsChangedPayload;
  }
}
