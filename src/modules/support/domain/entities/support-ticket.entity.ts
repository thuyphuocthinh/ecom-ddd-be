import { SupportErrorCodes } from '@/core/index.js';
import { SupportDomainException } from '../exceptions/support.exception.js';
import {
  canTransitionSupportStatus,
  FINAL_SUPPORT_STATUSES,
  SupportSenderType,
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
} from '../support-ticket.enums.js';

export const MAX_SUBJECT_LENGTH = 200;
export const MAX_MESSAGE_BODY_LENGTH = 4000;
export const MAX_MESSAGE_ATTACHMENTS = 5;

export interface SupportParticipant {
  id: string;
  displayName: string | null;
  email: string | null;
}

export interface SupportTicketMessageProps {
  id: string;
  senderType: SupportSenderType;
  senderId: string | null;
  senderName: string;
  body: string;
  attachments: readonly string[];
  isInternal: boolean;
  createdAt: Date;
}

export class SupportTicketMessage {
  private constructor(
    public readonly id: string,
    public readonly senderType: SupportSenderType,
    public readonly senderId: string | null,
    public readonly senderName: string,
    public readonly body: string,
    public readonly attachments: readonly string[],
    public readonly isInternal: boolean,
    public readonly createdAt: Date,
  ) {}

  static create(params: {
    id: string;
    senderType: SupportSenderType;
    senderId: string | null;
    senderName: string;
    body: string;
    attachments?: readonly string[];
    isInternal?: boolean;
    now?: Date;
  }): SupportTicketMessage {
    const body = params.body.trim();
    if (!body || body.length > MAX_MESSAGE_BODY_LENGTH) {
      throw new SupportDomainException(SupportErrorCodes.DOMAIN_EXCEPTION, {
        reason: `Nội dung tin nhắn không được rỗng và tối đa ${MAX_MESSAGE_BODY_LENGTH} ký tự`,
      });
    }
    const attachments = (params.attachments ?? [])
      .map((url) => url.trim())
      .filter(Boolean);
    if (attachments.length > MAX_MESSAGE_ATTACHMENTS) {
      throw new SupportDomainException(SupportErrorCodes.DOMAIN_EXCEPTION, {
        reason: `Tối đa ${MAX_MESSAGE_ATTACHMENTS} ảnh đính kèm cho mỗi tin nhắn`,
      });
    }
    return new SupportTicketMessage(
      params.id,
      params.senderType,
      params.senderId,
      params.senderName.trim() || 'Người dùng',
      body,
      attachments,
      Boolean(params.isInternal),
      params.now ?? new Date(),
    );
  }

  static restore(props: SupportTicketMessageProps): SupportTicketMessage {
    return new SupportTicketMessage(
      props.id,
      props.senderType,
      props.senderId,
      props.senderName,
      props.body,
      props.attachments ?? [],
      Boolean(props.isInternal),
      props.createdAt,
    );
  }
}

export interface SupportTicketProps {
  id: string;
  ticketCode: string;
  userId: string;
  orderId: string | null;
  aiSessionId: string | null;
  subject: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  version: number;
  aiHandoverSummary: string | null;
  assignedToId: string | null;
  lastRepliedAt: Date | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  customer: SupportParticipant;
  assignedTo: SupportParticipant | null;
  messageCount: number;
  messages: readonly SupportTicketMessage[];
}

export class SupportTicket {
  private constructor(private readonly props: SupportTicketProps) {}

  get id(): string {
    return this.props.id;
  }
  get ticketCode(): string {
    return this.props.ticketCode;
  }
  get userId(): string {
    return this.props.userId;
  }
  get orderId(): string | null {
    return this.props.orderId;
  }
  get aiSessionId(): string | null {
    return this.props.aiSessionId;
  }
  get subject(): string {
    return this.props.subject;
  }
  get category(): SupportTicketCategory {
    return this.props.category;
  }
  get priority(): SupportTicketPriority {
    return this.props.priority;
  }
  get status(): SupportTicketStatus {
    return this.props.status;
  }
  get version(): number {
    return this.props.version;
  }
  get aiHandoverSummary(): string | null {
    return this.props.aiHandoverSummary;
  }
  get assignedToId(): string | null {
    return this.props.assignedToId;
  }
  get lastRepliedAt(): Date | null {
    return this.props.lastRepliedAt;
  }
  get resolvedAt(): Date | null {
    return this.props.resolvedAt;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }
  get updatedAt(): Date {
    return this.props.updatedAt;
  }
  get customer(): SupportParticipant {
    return this.props.customer;
  }
  get assignedTo(): SupportParticipant | null {
    return this.props.assignedTo;
  }
  get messageCount(): number {
    return this.props.messageCount;
  }
  get messages(): readonly SupportTicketMessage[] {
    return this.props.messages;
  }

  get isClosed(): boolean {
    return FINAL_SUPPORT_STATUSES.includes(this.props.status);
  }

  static create(params: {
    id: string;
    ticketCode: string;
    userId: string;
    customer: SupportParticipant;
    subject: string;
    initialMessage: SupportTicketMessage;
    category?: SupportTicketCategory;
    priority?: SupportTicketPriority;
    orderId?: string | null;
    aiSessionId?: string | null;
    aiHandoverSummary?: string | null;
    now?: Date;
  }): SupportTicket {
    const subject = params.subject.trim();
    if (!subject || subject.length > MAX_SUBJECT_LENGTH) {
      throw new SupportDomainException(SupportErrorCodes.DOMAIN_EXCEPTION, {
        reason: `Tiêu đề không được rỗng và tối đa ${MAX_SUBJECT_LENGTH} ký tự`,
      });
    }
    const now = params.now ?? new Date();
    return new SupportTicket({
      id: params.id,
      ticketCode: params.ticketCode,
      userId: params.userId,
      orderId: params.orderId?.trim() || null,
      aiSessionId: params.aiSessionId?.trim() || null,
      subject,
      category: params.category ?? SupportTicketCategory.OTHER,
      priority: params.priority ?? SupportTicketPriority.NORMAL,
      status: SupportTicketStatus.OPEN,
      version: 1,
      aiHandoverSummary: params.aiHandoverSummary ?? null,
      assignedToId: null,
      lastRepliedAt: null,
      resolvedAt: null,
      createdAt: now,
      updatedAt: now,
      customer: params.customer,
      assignedTo: null,
      messageCount: 1,
      messages: [params.initialMessage],
    });
  }

  static restore(props: SupportTicketProps): SupportTicket {
    return new SupportTicket(props);
  }

  assertOwnedBy(userId: string): void {
    if (this.props.userId !== userId) {
      throw new SupportDomainException(SupportErrorCodes.TICKET_FORBIDDEN);
    }
  }

  resolveNextStatusOnCustomerReply(): SupportTicketStatus {
    if (this.isClosed) {
      throw new SupportDomainException(SupportErrorCodes.TICKET_CLOSED);
    }
    if (
      this.props.status === SupportTicketStatus.WAITING_CUSTOMER ||
      this.props.status === SupportTicketStatus.RESOLVED
    ) {
      return SupportTicketStatus.OPEN;
    }
    return this.props.status;
  }

  assertCanStaffReply(
    staffId: string,
    nextStatus: SupportTicketStatus,
    options?: { isInternal?: boolean },
  ): void {
    if (this.isClosed) {
      throw new SupportDomainException(SupportErrorCodes.TICKET_CLOSED);
    }
    if (options?.isInternal) {
      return;
    }
    if (
      this.props.assignedToId !== null &&
      this.props.assignedToId !== staffId
    ) {
      throw new SupportDomainException(
        SupportErrorCodes.TICKET_ALREADY_CLAIMED,
        {
          assignedToId: this.props.assignedToId,
          assignedToName:
            this.props.assignedTo?.displayName || this.props.assignedTo?.email,
        },
      );
    }
    if (!canTransitionSupportStatus(this.props.status, nextStatus)) {
      throw new SupportDomainException(
        SupportErrorCodes.INVALID_STATUS_TRANSITION,
        { from: this.props.status, to: nextStatus },
      );
    }
  }

  assertCanTransitionTo(nextStatus: SupportTicketStatus): void {
    if (!canTransitionSupportStatus(this.props.status, nextStatus)) {
      throw new SupportDomainException(
        SupportErrorCodes.INVALID_STATUS_TRANSITION,
        { from: this.props.status, to: nextStatus },
      );
    }
  }
}
