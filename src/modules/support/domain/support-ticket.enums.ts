export enum SupportTicketStatus {
  OPEN = 'OPEN',
  IN_PROGRESS = 'IN_PROGRESS',
  WAITING_CUSTOMER = 'WAITING_CUSTOMER',
  RESOLVED = 'RESOLVED',
  CLOSED = 'CLOSED',
}

export enum SupportTicketCategory {
  ORDER_ISSUE = 'ORDER_ISSUE',
  RETURN_REFUND = 'RETURN_REFUND',
  PAYMENT = 'PAYMENT',
  PRODUCT_INQUIRY = 'PRODUCT_INQUIRY',
  OTHER = 'OTHER',
}

export enum SupportTicketPriority {
  NORMAL = 'NORMAL',
  HIGH = 'HIGH',
  URGENT = 'URGENT',
}

export enum SupportSenderType {
  CUSTOMER = 'CUSTOMER',
  STAFF = 'STAFF',
  SYSTEM = 'SYSTEM',
}

export enum AiTranscriptRole {
  USER = 'user',
  ASSISTANT = 'assistant',
}

/** Kết quả nguyên tử khi nhân viên bấm "Nhận xử lý". */
export enum ClaimTicketOutcome {
  CLAIMED = 'CLAIMED',
  ALREADY_CLAIMED_BY_OTHER = 'ALREADY_CLAIMED_BY_OTHER',
  CLOSED = 'CLOSED',
  NOT_FOUND = 'NOT_FOUND',
}

/** Kết quả nguyên tử khi nhân viên gửi phản hồi. */
export enum StaffReplyOutcome {
  REPLIED = 'REPLIED',
  ALREADY_CLAIMED_BY_OTHER = 'ALREADY_CLAIMED_BY_OTHER',
  CLOSED = 'CLOSED',
  VERSION_CONFLICT = 'VERSION_CONFLICT',
  NOT_FOUND = 'NOT_FOUND',
}

/** Kết quả nguyên tử khi khách gửi tin nhắn bổ sung. */
export enum CustomerReplyOutcome {
  REPLIED = 'REPLIED',
  CLOSED = 'CLOSED',
  VERSION_CONFLICT = 'VERSION_CONFLICT',
  NOT_FOUND = 'NOT_FOUND',
}

export const ALL_SUPPORT_TICKET_STATUSES: readonly SupportTicketStatus[] = [
  SupportTicketStatus.OPEN,
  SupportTicketStatus.IN_PROGRESS,
  SupportTicketStatus.WAITING_CUSTOMER,
  SupportTicketStatus.RESOLVED,
  SupportTicketStatus.CLOSED,
];

export const FINAL_SUPPORT_STATUSES: readonly SupportTicketStatus[] = [
  SupportTicketStatus.CLOSED,
];

interface SupportStatusTransition {
  from: SupportTicketStatus;
  to: SupportTicketStatus;
}

/** State Machine cho phiếu hỗ trợ: CLOSED là trạng thái kết thúc, mọi trạng thái mở khác đều chuyển hợp lệ. */
export const SUPPORT_TICKET_TRANSITIONS: readonly SupportStatusTransition[] = [
  { from: SupportTicketStatus.OPEN, to: SupportTicketStatus.IN_PROGRESS },
  { from: SupportTicketStatus.OPEN, to: SupportTicketStatus.WAITING_CUSTOMER },
  { from: SupportTicketStatus.OPEN, to: SupportTicketStatus.RESOLVED },
  { from: SupportTicketStatus.OPEN, to: SupportTicketStatus.CLOSED },

  { from: SupportTicketStatus.IN_PROGRESS, to: SupportTicketStatus.OPEN },
  {
    from: SupportTicketStatus.IN_PROGRESS,
    to: SupportTicketStatus.WAITING_CUSTOMER,
  },
  { from: SupportTicketStatus.IN_PROGRESS, to: SupportTicketStatus.RESOLVED },
  { from: SupportTicketStatus.IN_PROGRESS, to: SupportTicketStatus.CLOSED },

  { from: SupportTicketStatus.WAITING_CUSTOMER, to: SupportTicketStatus.OPEN },
  {
    from: SupportTicketStatus.WAITING_CUSTOMER,
    to: SupportTicketStatus.IN_PROGRESS,
  },
  {
    from: SupportTicketStatus.WAITING_CUSTOMER,
    to: SupportTicketStatus.RESOLVED,
  },
  {
    from: SupportTicketStatus.WAITING_CUSTOMER,
    to: SupportTicketStatus.CLOSED,
  },

  { from: SupportTicketStatus.RESOLVED, to: SupportTicketStatus.OPEN },
  { from: SupportTicketStatus.RESOLVED, to: SupportTicketStatus.IN_PROGRESS },
  {
    from: SupportTicketStatus.RESOLVED,
    to: SupportTicketStatus.WAITING_CUSTOMER,
  },
  { from: SupportTicketStatus.RESOLVED, to: SupportTicketStatus.CLOSED },
];

export function canTransitionSupportStatus(
  from: SupportTicketStatus,
  to: SupportTicketStatus,
): boolean {
  if (from === to) return true;
  return SUPPORT_TICKET_TRANSITIONS.some(
    (step) => step.from === from && step.to === to,
  );
}

export function isResolvedOrClosedStatus(status: SupportTicketStatus): boolean {
  return (
    status === SupportTicketStatus.RESOLVED ||
    status === SupportTicketStatus.CLOSED
  );
}

export type SupportTicketStatusCounts = Record<SupportTicketStatus, number> & {
  total: number;
};
