import type { NumberedPage } from '@/core/index.js';
import type {
  SupportTicket,
  SupportTicketMessage,
} from '../entities/support-ticket.entity.js';
import {
  ClaimTicketOutcome,
  CustomerReplyOutcome,
  StaffReplyOutcome,
  type SupportTicketCategory,
  type SupportTicketPriority,
  type SupportTicketStatus,
  type SupportTicketStatusCounts,
} from '../support-ticket.enums.js';

export const SUPPORT_TICKET_REPOSITORY = Symbol('SUPPORT_TICKET_REPOSITORY');

export interface ListCustomerTicketsCriteria {
  userId: string;
  status?: SupportTicketStatus;
  page?: number;
  limit?: number;
}

export interface ListAdminTicketsCriteria {
  status?: SupportTicketStatus;
  category?: SupportTicketCategory;
  priority?: SupportTicketPriority;
  assignedToId?: string;
  unassignedOnly?: boolean;
  search?: string;
  page?: number;
  limit?: number;
}

export type ClaimTicketResult =
  | { outcome: ClaimTicketOutcome.CLAIMED; ticket: SupportTicket }
  | {
      outcome: ClaimTicketOutcome.ALREADY_CLAIMED_BY_OTHER;
      ticket: SupportTicket;
    }
  | { outcome: ClaimTicketOutcome.CLOSED; ticket: SupportTicket }
  | { outcome: ClaimTicketOutcome.NOT_FOUND };

export type StaffReplyResult =
  | { outcome: StaffReplyOutcome.REPLIED; ticket: SupportTicket }
  | {
      outcome: StaffReplyOutcome.ALREADY_CLAIMED_BY_OTHER;
      ticket: SupportTicket;
    }
  | { outcome: StaffReplyOutcome.CLOSED; ticket: SupportTicket }
  | { outcome: StaffReplyOutcome.VERSION_CONFLICT }
  | { outcome: StaffReplyOutcome.NOT_FOUND };

export type CustomerReplyResult =
  | { outcome: CustomerReplyOutcome.REPLIED; ticket: SupportTicket }
  | { outcome: CustomerReplyOutcome.CLOSED }
  | { outcome: CustomerReplyOutcome.VERSION_CONFLICT }
  | { outcome: CustomerReplyOutcome.NOT_FOUND };

export interface ISupportTicketRepository {
  create(ticket: SupportTicket): Promise<SupportTicket>;
  findById(
    ticketId: string,
    options?: { includeInternal?: boolean },
  ): Promise<SupportTicket | null>;
  listByUser(
    criteria: ListCustomerTicketsCriteria,
  ): Promise<NumberedPage<SupportTicket>>;
  listForAdmin(
    criteria: ListAdminTicketsCriteria,
  ): Promise<NumberedPage<SupportTicket>>;
  countByStatus(): Promise<SupportTicketStatusCounts>;

  claimAtomic(ticketId: string, staffId: string): Promise<ClaimTicketResult>;

  appendStaffReplyAtomic(params: {
    ticketId: string;
    staffId: string;
    expectedVersion: number;
    nextStatus: SupportTicketStatus;
    isInternal?: boolean;
    message: SupportTicketMessage;
  }): Promise<StaffReplyResult>;

  appendCustomerReplyAtomic(params: {
    ticketId: string;
    userId: string;
    expectedVersion: number;
    nextStatus: SupportTicketStatus;
    message: SupportTicketMessage;
  }): Promise<CustomerReplyResult>;

  updateByAdminAtomic(params: {
    ticketId: string;
    expectedVersion: number;
    status?: SupportTicketStatus;
    priority?: SupportTicketPriority;
    assignedToId?: string | null;
    actorId?: string;
  }): Promise<SupportTicket | null>;
}
