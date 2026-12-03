import {
  ALL_SUPPORT_TICKET_STATUSES,
  type SupportParticipant,
  type SupportSenderType,
  type SupportTicket,
  type SupportTicketCategory,
  type SupportTicketMessage,
  type SupportTicketPriority,
  type SupportTicketStatus,
  type SupportTicketStatusCounts,
} from '../../domain/index.js';

export interface SupportParticipantResponse {
  id: string;
  displayName: string | null;
  email: string | null;
}

export interface SupportTicketMessageResponse {
  id: string;
  senderType: SupportSenderType;
  senderId: string | null;
  senderName: string;
  body: string;
  attachments: string[];
  isInternal: boolean;
  createdAt: Date;
}

export interface SupportTicketSummaryResponse {
  id: string;
  ticketCode: string;
  orderId: string | null;
  aiSessionId: string | null;
  subject: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  version: number;
  aiHandoverSummary: string | null;
  customer: SupportParticipantResponse;
  assignedTo: SupportParticipantResponse | null;
  messageCount: number;
  lastRepliedAt: Date | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SupportTicketDetailResponse extends SupportTicketSummaryResponse {
  messages: SupportTicketMessageResponse[];
}

function toParticipant(p: SupportParticipant): SupportParticipantResponse {
  return { id: p.id, displayName: p.displayName, email: p.email };
}

export class SupportTicketViewMapper {
  static toMessage(m: SupportTicketMessage): SupportTicketMessageResponse {
    return {
      id: m.id,
      senderType: m.senderType,
      senderId: m.senderId,
      senderName: m.senderName,
      body: m.body,
      attachments: [...m.attachments],
      isInternal: m.isInternal,
      createdAt: m.createdAt,
    };
  }

  static toSummary(ticket: SupportTicket): SupportTicketSummaryResponse {
    return {
      id: ticket.id,
      ticketCode: ticket.ticketCode,
      orderId: ticket.orderId,
      aiSessionId: ticket.aiSessionId,
      subject: ticket.subject,
      category: ticket.category,
      priority: ticket.priority,
      status: ticket.status,
      version: ticket.version,
      aiHandoverSummary: ticket.aiHandoverSummary,
      customer: toParticipant(ticket.customer),
      assignedTo: ticket.assignedTo ? toParticipant(ticket.assignedTo) : null,
      messageCount: ticket.messageCount,
      lastRepliedAt: ticket.lastRepliedAt,
      resolvedAt: ticket.resolvedAt,
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
    };
  }

  static toDetail(ticket: SupportTicket): SupportTicketDetailResponse {
    return {
      ...SupportTicketViewMapper.toSummary(ticket),
      messages: ticket.messages.map(SupportTicketViewMapper.toMessage),
    };
  }

  static toCounts(counts: SupportTicketStatusCounts): Record<string, number> {
    const output: Record<string, number> = { '': counts.total };
    for (const status of ALL_SUPPORT_TICKET_STATUSES) {
      output[status] = counts[status];
    }
    return output;
  }
}
