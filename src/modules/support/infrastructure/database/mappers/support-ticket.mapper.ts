import { CredentialProvider, type Prisma } from '@prisma/client';
import {
  SupportSenderType,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketMessage,
  SupportTicketPriority,
  SupportTicketStatus,
  type SupportParticipant,
} from '../../../domain/index.js';

export const USER_PARTICIPANT_SELECT = {
  id: true,
  displayName: true,
  credentials: {
    where: { provider: CredentialProvider.EMAIL },
    select: { identifier: true },
    take: 1,
  },
} satisfies Prisma.UserSelect;

export const SUPPORT_TICKET_SUMMARY_SELECT = {
  id: true,
  ticketCode: true,
  userId: true,
  orderId: true,
  aiSessionId: true,
  subject: true,
  category: true,
  priority: true,
  status: true,
  version: true,
  aiHandoverSummary: true,
  assignedToId: true,
  lastRepliedAt: true,
  resolvedAt: true,
  createdAt: true,
  updatedAt: true,
  user: { select: USER_PARTICIPANT_SELECT },
  assignedTo: { select: USER_PARTICIPANT_SELECT },
  _count: { select: { messages: true } },
} satisfies Prisma.SupportTicketSelect;

export const SUPPORT_TICKET_CUSTOMER_SUMMARY_SELECT = {
  ...SUPPORT_TICKET_SUMMARY_SELECT,
  _count: {
    select: {
      messages: { where: { isInternal: false } },
    },
  },
} satisfies Prisma.SupportTicketSelect;

const SUPPORT_TICKET_MESSAGE_SELECT = {
  id: true,
  senderType: true,
  senderId: true,
  senderName: true,
  body: true,
  attachments: true,
  isInternal: true,
  createdAt: true,
} satisfies Prisma.SupportTicketMessageSelect;

export const SUPPORT_TICKET_DETAIL_SELECT = {
  ...SUPPORT_TICKET_SUMMARY_SELECT,
  messages: {
    select: SUPPORT_TICKET_MESSAGE_SELECT,
    orderBy: { createdAt: 'asc' as const },
  },
} satisfies Prisma.SupportTicketSelect;

export const SUPPORT_TICKET_CUSTOMER_DETAIL_SELECT = {
  ...SUPPORT_TICKET_CUSTOMER_SUMMARY_SELECT,
  messages: {
    where: { isInternal: false },
    select: SUPPORT_TICKET_MESSAGE_SELECT,
    orderBy: { createdAt: 'asc' as const },
  },
} satisfies Prisma.SupportTicketSelect;

export function getSupportTicketDetailSelect(includeInternal: boolean) {
  return includeInternal
    ? SUPPORT_TICKET_DETAIL_SELECT
    : SUPPORT_TICKET_CUSTOMER_DETAIL_SELECT;
}

export type PrismaSupportTicketSummaryRow = Prisma.SupportTicketGetPayload<{
  select: typeof SUPPORT_TICKET_SUMMARY_SELECT;
}>;

export type PrismaSupportTicketDetailRow = Prisma.SupportTicketGetPayload<{
  select: typeof SUPPORT_TICKET_DETAIL_SELECT;
}>;

function mapParticipant(
  row: PrismaSupportTicketSummaryRow['user'],
): SupportParticipant {
  return {
    id: row.id,
    displayName: row.displayName,
    email: row.credentials[0]?.identifier ?? null,
  };
}

export class SupportTicketMapper {
  static toDomainSummary(row: PrismaSupportTicketSummaryRow): SupportTicket {
    return SupportTicket.restore({
      id: row.id,
      ticketCode: row.ticketCode,
      userId: row.userId,
      orderId: row.orderId,
      aiSessionId: row.aiSessionId,
      subject: row.subject,
      category: row.category as SupportTicketCategory,
      priority: row.priority as SupportTicketPriority,
      status: row.status as SupportTicketStatus,
      version: row.version,
      aiHandoverSummary: row.aiHandoverSummary,
      assignedToId: row.assignedToId,
      lastRepliedAt: row.lastRepliedAt,
      resolvedAt: row.resolvedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      customer: mapParticipant(row.user),
      assignedTo: row.assignedTo ? mapParticipant(row.assignedTo) : null,
      messageCount: row._count.messages,
      messages: [],
    });
  }

  static toDomainDetail(row: PrismaSupportTicketDetailRow): SupportTicket {
    return SupportTicket.restore({
      id: row.id,
      ticketCode: row.ticketCode,
      userId: row.userId,
      orderId: row.orderId,
      aiSessionId: row.aiSessionId,
      subject: row.subject,
      category: row.category as SupportTicketCategory,
      priority: row.priority as SupportTicketPriority,
      status: row.status as SupportTicketStatus,
      version: row.version,
      aiHandoverSummary: row.aiHandoverSummary,
      assignedToId: row.assignedToId,
      lastRepliedAt: row.lastRepliedAt,
      resolvedAt: row.resolvedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      customer: mapParticipant(row.user),
      assignedTo: row.assignedTo ? mapParticipant(row.assignedTo) : null,
      messageCount: row._count.messages,
      messages: row.messages.map((m) =>
        SupportTicketMessage.restore({
          id: m.id,
          senderType: m.senderType as SupportSenderType,
          senderId: m.senderId,
          senderName: m.senderName,
          body: m.body,
          attachments: m.attachments,
          isInternal: m.isInternal,
          createdAt: m.createdAt,
        }),
      ),
    });
  }
}
