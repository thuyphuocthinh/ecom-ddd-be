import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  Permission,
  snowflake,
  SupportErrorCodes,
  WEBSOCKET_DISPATCHER,
  WsRoom,
  type IWebSocketDispatcher,
  type NumberedPage,
} from '@/core/index.js';
import {
  buildAiHandoverSummary,
  buildSupportTicketCode,
  ClaimTicketOutcome,
  CustomerReplyOutcome,
  StaffReplyOutcome,
  SUPPORT_TICKET_REPOSITORY,
  SupportDomainException,
  SupportSenderType,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketMessage,
  SupportTicketPriority,
  SupportTicketStatus,
  type AiTranscriptSnippet,
  type ISupportTicketRepository,
  type ListAdminTicketsCriteria,
  type ListCustomerTicketsCriteria,
  type SupportTicketStatusCounts,
} from '../../domain/index.js';
import { SupportTicketViewMapper } from '../../presentation/mappers/support-ticket-view.mapper.js';
import { SupportWsEvent } from '../../presentation/realtime/support-ws.events.js';
import type {
  CreateAiEscalationInput,
  CreatedSupportTicketCardView,
  ISupportTicketPort,
} from '../ports/support-ticket.port.js';
import {
  SUPPORT_USER_CONTACT_PORT,
  type ISupportUserContactPort,
} from '../ports/support-user-contact.port.js';
import { SupportEmailNotifierService } from './support-email-notifier.service.js';

export interface CreateCustomerTicketInput {
  subject: string;
  description: string;
  category?: SupportTicketCategory;
  priority?: SupportTicketPriority;
  orderId?: string;
  aiSessionId?: string;
  handoverSummary?: string;
  transcript?: readonly AiTranscriptSnippet[];
  attachments?: readonly string[];
}

export interface UpdateTicketAsAdminInput {
  status?: SupportTicketStatus;
  priority?: SupportTicketPriority;
  assignedToId?: string | null;
  expectedVersion?: number;
}

@Injectable()
export class SupportTicketService implements ISupportTicketPort {
  constructor(
    @Inject(SUPPORT_TICKET_REPOSITORY)
    private readonly tickets: ISupportTicketRepository,
    @Inject(SUPPORT_USER_CONTACT_PORT)
    private readonly contacts: ISupportUserContactPort,
    private readonly emailNotifier: SupportEmailNotifierService,
    @Optional()
    @Inject(WEBSOCKET_DISPATCHER)
    private readonly wsDispatcher?: IWebSocketDispatcher,
  ) {}

  async createCustomerTicket(
    userId: string,
    input: CreateCustomerTicketInput,
  ): Promise<SupportTicket> {
    const contact = await this.contacts.getContact(userId);
    const senderName = contact?.displayName || contact?.email || 'Khách hàng';

    const rawId = snowflake.nextId();
    const initialMessage = SupportTicketMessage.create({
      id: `tmsg_${snowflake.nextId()}`,
      senderType: SupportSenderType.CUSTOMER,
      senderId: userId,
      senderName,
      body: input.description,
      attachments: input.attachments,
      isInternal: false,
    });

    const ticket = SupportTicket.create({
      id: `tkt_${rawId}`,
      ticketCode: buildSupportTicketCode(rawId),
      userId,
      customer: {
        id: userId,
        displayName: contact?.displayName ?? null,
        email: contact?.email ?? null,
      },
      subject: input.subject,
      category: input.category,
      priority: input.priority,
      orderId: input.orderId,
      aiSessionId: input.aiSessionId,
      aiHandoverSummary: buildAiHandoverSummary({
        manualSummary: input.handoverSummary,
        transcript: input.transcript,
      }),
      initialMessage,
    });

    const created = await this.tickets.create(ticket);

    this.wsDispatcher?.emitToPermission(
      Permission.SUPPORT_READ,
      SupportWsEvent.TICKET_CREATED,
      { ticketId: created.id, ticketCode: created.ticketCode },
    );
    this.wsDispatcher?.emitToPermission(
      Permission.SUPPORT_READ,
      SupportWsEvent.COUNTS_CHANGED,
      { reason: 'CREATED' },
    );

    const customerEmail = created.customer.email;
    if (customerEmail) {
      void this.emailNotifier.notifyTicketCreated({
        toEmail: customerEmail,
        customerName: created.customer.displayName || customerEmail,
        ticketId: created.id,
        ticketCode: created.ticketCode,
        subject: created.subject,
      });
    }

    return created;
  }

  async createFromAi(
    userId: string,
    input: CreateAiEscalationInput,
  ): Promise<CreatedSupportTicketCardView> {
    const ticket = await this.createCustomerTicket(userId, input);
    return {
      type: 'support_ticket_created',
      ticketId: ticket.id,
      ticketCode: ticket.ticketCode,
      subject: ticket.subject,
      category: ticket.category,
      status: ticket.status,
    };
  }

  listCustomerTickets(
    criteria: ListCustomerTicketsCriteria,
  ): Promise<NumberedPage<SupportTicket>> {
    return this.tickets.listByUser(criteria);
  }

  async getCustomerTicketDetail(
    userId: string,
    ticketId: string,
  ): Promise<SupportTicket> {
    const ticket = await this.tickets.findById(ticketId, {
      includeInternal: false,
    });
    if (!ticket) {
      throw new SupportDomainException(SupportErrorCodes.TICKET_NOT_FOUND);
    }
    ticket.assertOwnedBy(userId);
    return ticket;
  }

  async replyAsCustomer(
    userId: string,
    ticketId: string,
    body: string,
    attachments?: readonly string[],
  ): Promise<SupportTicket> {
    const existing = await this.getCustomerTicketDetail(userId, ticketId);
    const nextStatus = existing.resolveNextStatusOnCustomerReply();

    const contact = await this.contacts.getContact(userId);
    const senderName =
      contact?.displayName ||
      existing.customer.displayName ||
      existing.customer.email ||
      'Khách hàng';

    const message = SupportTicketMessage.create({
      id: `tmsg_${snowflake.nextId()}`,
      senderType: SupportSenderType.CUSTOMER,
      senderId: userId,
      senderName,
      body,
      attachments,
      isInternal: false,
    });

    const result = await this.tickets.appendCustomerReplyAtomic({
      ticketId: existing.id,
      userId,
      expectedVersion: existing.version,
      nextStatus,
      message,
    });

    switch (result.outcome) {
      case CustomerReplyOutcome.REPLIED: {
        this.wsDispatcher?.emitToRooms(
          [
            WsRoom.user(result.ticket.userId),
            WsRoom.permission(Permission.SUPPORT_READ),
          ],
          SupportWsEvent.MESSAGE_NEW,
          {
            ticketId: result.ticket.id,
            version: result.ticket.version,
            status: result.ticket.status,
            message: SupportTicketViewMapper.toMessage(message),
          },
        );
        this.wsDispatcher?.emitToPermission(
          Permission.SUPPORT_READ,
          SupportWsEvent.COUNTS_CHANGED,
          { reason: 'REPLIED' },
        );
        return result.ticket;
      }
      case CustomerReplyOutcome.NOT_FOUND:
        throw new SupportDomainException(SupportErrorCodes.TICKET_NOT_FOUND);
      case CustomerReplyOutcome.CLOSED:
        throw new SupportDomainException(SupportErrorCodes.TICKET_CLOSED);
      case CustomerReplyOutcome.VERSION_CONFLICT:
        throw new SupportDomainException(
          SupportErrorCodes.TICKET_VERSION_CONFLICT,
        );
    }
  }

  listAdminTickets(
    criteria: ListAdminTicketsCriteria,
  ): Promise<NumberedPage<SupportTicket>> {
    return this.tickets.listForAdmin(criteria);
  }

  getAdminTicketCounts(): Promise<SupportTicketStatusCounts> {
    return this.tickets.countByStatus();
  }

  async getAdminTicketDetail(ticketId: string): Promise<SupportTicket> {
    const ticket = await this.tickets.findById(ticketId, {
      includeInternal: true,
    });
    if (!ticket) {
      throw new SupportDomainException(SupportErrorCodes.TICKET_NOT_FOUND);
    }
    return ticket;
  }

  async claimAsStaff(
    staffId: string,
    ticketId: string,
  ): Promise<SupportTicket> {
    const result = await this.tickets.claimAtomic(ticketId, staffId);

    switch (result.outcome) {
      case ClaimTicketOutcome.CLAIMED:
        this.emitTicketUpdated(result.ticket);
        return result.ticket;
      case ClaimTicketOutcome.NOT_FOUND:
        throw new SupportDomainException(SupportErrorCodes.TICKET_NOT_FOUND);
      case ClaimTicketOutcome.CLOSED:
        throw new SupportDomainException(SupportErrorCodes.TICKET_CLOSED);
      case ClaimTicketOutcome.ALREADY_CLAIMED_BY_OTHER:
        throw new SupportDomainException(
          SupportErrorCodes.TICKET_ALREADY_CLAIMED,
          {
            assignedToId: result.ticket.assignedToId,
            assignedToName:
              result.ticket.assignedTo?.displayName ||
              result.ticket.assignedTo?.email,
          },
        );
    }
  }

  async replyAsStaff(
    staffId: string,
    ticketId: string,
    input: {
      body: string;
      nextStatus?: SupportTicketStatus;
      isInternal?: boolean;
      attachments?: readonly string[];
      expectedVersion?: number;
    },
  ): Promise<SupportTicket> {
    const existing = await this.getAdminTicketDetail(ticketId);
    const isInternal = Boolean(input.isInternal);
    const nextStatus = isInternal
      ? existing.status
      : (input.nextStatus ?? SupportTicketStatus.WAITING_CUSTOMER);

    existing.assertCanStaffReply(staffId, nextStatus, { isInternal });

    const staffContact = await this.contacts.getContact(staffId);
    const staffName =
      staffContact?.displayName || staffContact?.email || 'Nhân viên CSKH';

    const message = SupportTicketMessage.create({
      id: `tmsg_${snowflake.nextId()}`,
      senderType: SupportSenderType.STAFF,
      senderId: staffId,
      senderName: staffName,
      body: input.body,
      attachments: input.attachments,
      isInternal,
    });

    const result = await this.tickets.appendStaffReplyAtomic({
      ticketId: existing.id,
      staffId,
      expectedVersion: input.expectedVersion ?? existing.version,
      nextStatus,
      isInternal,
      message,
    });

    switch (result.outcome) {
      case StaffReplyOutcome.NOT_FOUND:
        throw new SupportDomainException(SupportErrorCodes.TICKET_NOT_FOUND);
      case StaffReplyOutcome.CLOSED:
        throw new SupportDomainException(SupportErrorCodes.TICKET_CLOSED);
      case StaffReplyOutcome.ALREADY_CLAIMED_BY_OTHER:
        throw new SupportDomainException(
          SupportErrorCodes.TICKET_ALREADY_CLAIMED,
          {
            assignedToId: result.ticket.assignedToId,
            assignedToName:
              result.ticket.assignedTo?.displayName ||
              result.ticket.assignedTo?.email,
          },
        );
      case StaffReplyOutcome.VERSION_CONFLICT:
        throw new SupportDomainException(
          SupportErrorCodes.TICKET_VERSION_CONFLICT,
        );
      case StaffReplyOutcome.REPLIED: {
        const messagePayload = {
          ticketId: result.ticket.id,
          version: result.ticket.version,
          status: result.ticket.status,
          message: SupportTicketViewMapper.toMessage(message),
        };

        if (isInternal) {
          // Ghi chú nội bộ: CHỈ đẩy tới nhân viên có quyền support:read, KHÔNG gửi khách, KHÔNG gửi email
          this.wsDispatcher?.emitToPermission(
            Permission.SUPPORT_READ,
            SupportWsEvent.MESSAGE_NEW,
            messagePayload,
          );
          return result.ticket;
        }

        this.wsDispatcher?.emitToRooms(
          [
            WsRoom.user(result.ticket.userId),
            WsRoom.permission(Permission.SUPPORT_READ),
          ],
          SupportWsEvent.MESSAGE_NEW,
          messagePayload,
        );
        this.wsDispatcher?.emitToPermission(
          Permission.SUPPORT_READ,
          SupportWsEvent.COUNTS_CHANGED,
          { reason: 'REPLIED' },
        );

        const customerEmail = result.ticket.customer.email;
        if (customerEmail) {
          void this.emailNotifier.notifyStaffReply({
            toEmail: customerEmail,
            customerName: result.ticket.customer.displayName || customerEmail,
            ticketId: result.ticket.id,
            ticketCode: result.ticket.ticketCode,
            subject: result.ticket.subject,
            staffName,
            replyBody: message.body,
          });
        }
        return result.ticket;
      }
    }
  }

  async updateAsAdmin(
    ticketId: string,
    input: UpdateTicketAsAdminInput,
    actorId?: string,
  ): Promise<SupportTicket> {
    const existing = await this.getAdminTicketDetail(ticketId);
    if (input.status !== undefined) {
      existing.assertCanTransitionTo(input.status);
    }

    const updated = await this.tickets.updateByAdminAtomic({
      ticketId: existing.id,
      expectedVersion: input.expectedVersion ?? existing.version,
      status: input.status,
      priority: input.priority,
      assignedToId: input.assignedToId,
      actorId,
    });

    if (!updated) {
      throw new SupportDomainException(
        SupportErrorCodes.TICKET_VERSION_CONFLICT,
      );
    }

    this.emitTicketUpdated(updated);
    return updated;
  }

  private emitTicketUpdated(ticket: SupportTicket): void {
    this.wsDispatcher?.emitToRooms(
      [WsRoom.user(ticket.userId), WsRoom.permission(Permission.SUPPORT_READ)],
      SupportWsEvent.TICKET_UPDATED,
      {
        ticketId: ticket.id,
        version: ticket.version,
        status: ticket.status,
        priority: ticket.priority,
        assignedToId: ticket.assignedToId,
      },
    );
    this.wsDispatcher?.emitToPermission(
      Permission.SUPPORT_READ,
      SupportWsEvent.COUNTS_CHANGED,
      { reason: 'UPDATED' },
    );
  }
}
