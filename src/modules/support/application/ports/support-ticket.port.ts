import type { NumberedPage } from '@/core/index.js';
import type {
  ListAdminTicketsCriteria,
  ListCustomerTicketsCriteria,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
  SupportTicketStatusCounts,
} from '../../domain/index.js';

export const SUPPORT_TICKET_PORT = Symbol('SUPPORT_TICKET_PORT');

export interface CreateAiEscalationInput {
  subject: string;
  description: string;
  category?: SupportTicketCategory;
  priority?: SupportTicketPriority;
  orderId?: string;
  aiSessionId?: string;
  handoverSummary?: string;
}

export interface CreatedSupportTicketCardView {
  type: 'support_ticket_created';
  ticketId: string;
  ticketCode: string;
  subject: string;
  category: SupportTicketCategory;
  status: SupportTicketStatus;
}

export interface ISupportTicketPort {
  createFromAi(
    userId: string,
    input: CreateAiEscalationInput,
  ): Promise<CreatedSupportTicketCardView>;

  listCustomerTickets(
    criteria: ListCustomerTicketsCriteria,
  ): Promise<NumberedPage<SupportTicket>>;

  getCustomerTicketDetail(
    userId: string,
    ticketId: string,
  ): Promise<SupportTicket>;

  replyAsCustomer(
    userId: string,
    ticketId: string,
    body: string,
    attachments?: readonly string[],
  ): Promise<SupportTicket>;

  getAdminTicketCounts(): Promise<SupportTicketStatusCounts>;

  listAdminTickets(
    criteria: ListAdminTicketsCriteria,
  ): Promise<NumberedPage<SupportTicket>>;

  getAdminTicketDetail(ticketId: string): Promise<SupportTicket>;

  claimAsStaff(staffId: string, ticketId: string): Promise<SupportTicket>;

  replyAsStaff(
    staffId: string,
    ticketId: string,
    input: {
      body: string;
      nextStatus?: SupportTicketStatus;
      isInternal?: boolean;
      attachments?: readonly string[];
      expectedVersion?: number;
    },
  ): Promise<SupportTicket>;

  updateAsAdmin(
    ticketId: string,
    input: {
      status?: SupportTicketStatus;
      priority?: SupportTicketPriority;
      assignedToId?: string | null;
      expectedVersion?: number;
    },
    actorId?: string,
  ): Promise<SupportTicket>;
}
