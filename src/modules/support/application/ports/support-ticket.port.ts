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

  getAdminTicketCounts(): Promise<SupportTicketStatusCounts>;

  listAdminTickets(
    criteria: ListAdminTicketsCriteria,
  ): Promise<NumberedPage<SupportTicket>>;
}
