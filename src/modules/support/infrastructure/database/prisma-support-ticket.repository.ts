import { Injectable } from '@nestjs/common';
import {
  CredentialProvider,
  Prisma,
  type SupportSenderType as PrismaSupportSenderType,
  type SupportTicketCategory as PrismaSupportTicketCategory,
  type SupportTicketPriority as PrismaSupportTicketPriority,
  type SupportTicketStatus as PrismaSupportTicketStatus,
} from '@prisma/client';
import {
  parseDefensivePagination,
  PrismaService,
  toCappedNumberedPage,
  type NumberedPage,
} from '@/core/index.js';
import {
  ALL_SUPPORT_TICKET_STATUSES,
  ClaimTicketOutcome,
  CustomerReplyOutcome,
  isResolvedOrClosedStatus,
  StaffReplyOutcome,
  supportCustomerRepliedEvent,
  supportStaffRepliedEvent,
  supportTicketCreatedEvent,
  SupportTicketStatus,
  supportTicketUpdatedEvent,
  type ClaimTicketResult,
  type CustomerReplyResult,
  type ISupportTicketRepository,
  type ListAdminTicketsCriteria,
  type ListCustomerTicketsCriteria,
  type StaffReplyResult,
  type SupportOutboxEventDraft,
  type SupportTicket,
  type SupportTicketMessage,
  type SupportTicketPriority,
  type SupportTicketStatusCounts,
} from '../../domain/index.js';
import {
  getSupportTicketDetailSelect,
  SUPPORT_TICKET_CUSTOMER_DETAIL_SELECT,
  SUPPORT_TICKET_CUSTOMER_SUMMARY_SELECT,
  SUPPORT_TICKET_DETAIL_SELECT,
  SUPPORT_TICKET_SUMMARY_SELECT,
  SupportTicketMapper,
} from './mappers/support-ticket.mapper.js';

const DATABASE_NOW = Prisma.sql`(now() AT TIME ZONE 'UTC')`;

@Injectable()
export class PrismaSupportTicketRepository implements ISupportTicketRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(ticket: SupportTicket): Promise<SupportTicket> {
    const initialMsg = ticket.messages[0];
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.supportTicket.create({
        data: {
          id: ticket.id,
          ticketCode: ticket.ticketCode,
          userId: ticket.userId,
          orderId: ticket.orderId,
          aiSessionId: ticket.aiSessionId,
          subject: ticket.subject,
          category: ticket.category as unknown as PrismaSupportTicketCategory,
          priority: ticket.priority as unknown as PrismaSupportTicketPriority,
          status: ticket.status as unknown as PrismaSupportTicketStatus,
          version: ticket.version,
          aiHandoverSummary: ticket.aiHandoverSummary,
          ...(initialMsg
            ? {
                messages: {
                  create: {
                    id: initialMsg.id,
                    senderType:
                      initialMsg.senderType as unknown as PrismaSupportSenderType,
                    senderId: initialMsg.senderId,
                    senderName: initialMsg.senderName,
                    body: initialMsg.body,
                    attachments: [...initialMsg.attachments],
                    isInternal: initialMsg.isInternal,
                  },
                },
              }
            : {}),
        },
        select: SUPPORT_TICKET_DETAIL_SELECT,
      });

      await this.writeOutboxEvent(
        tx,
        supportTicketCreatedEvent({
          ticketId: ticket.id,
          ticketCode: ticket.ticketCode,
          userId: ticket.userId,
          subject: ticket.subject,
          category: ticket.category,
          priority: ticket.priority,
          orderId: ticket.orderId,
        }),
      );

      return SupportTicketMapper.toDomainDetail(row);
    });
  }

  async findById(
    ticketId: string,
    options?: { includeInternal?: boolean },
  ): Promise<SupportTicket | null> {
    const includeInternal = options?.includeInternal ?? true;
    const row = await this.prisma.supportTicket.findUnique({
      where: { id: ticketId },
      select: getSupportTicketDetailSelect(includeInternal),
    });
    return row ? SupportTicketMapper.toDomainDetail(row) : null;
  }

  async listByUser(
    criteria: ListCustomerTicketsCriteria,
  ): Promise<NumberedPage<SupportTicket>> {
    const { page, limit, skip } = parseDefensivePagination(criteria, {
      defaultLimit: 10,
      maxLimit: 50,
    });
    const where: Prisma.SupportTicketWhereInput = {
      userId: criteria.userId,
      ...(criteria.status
        ? { status: criteria.status as unknown as PrismaSupportTicketStatus }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.supportTicket.findMany({
        where,
        select: SUPPORT_TICKET_CUSTOMER_SUMMARY_SELECT,
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.supportTicket.count({ where }),
    ]);

    return toCappedNumberedPage(rows.map(SupportTicketMapper.toDomainSummary), {
      page,
      limit,
      total,
    });
  }

  async listForAdmin(
    criteria: ListAdminTicketsCriteria,
  ): Promise<NumberedPage<SupportTicket>> {
    const { page, limit, skip } = parseDefensivePagination(criteria, {
      defaultLimit: 20,
      maxLimit: 100,
    });
    const search = criteria.search?.trim();

    const where: Prisma.SupportTicketWhereInput = {
      ...(criteria.status
        ? { status: criteria.status as unknown as PrismaSupportTicketStatus }
        : {}),
      ...(criteria.category
        ? {
            category:
              criteria.category as unknown as PrismaSupportTicketCategory,
          }
        : {}),
      ...(criteria.priority
        ? {
            priority:
              criteria.priority as unknown as PrismaSupportTicketPriority,
          }
        : {}),
      ...(criteria.unassignedOnly
        ? { assignedToId: null }
        : criteria.assignedToId
          ? { assignedToId: criteria.assignedToId }
          : {}),
      ...(search
        ? {
            OR: [
              { ticketCode: { contains: search, mode: 'insensitive' } },
              { subject: { contains: search, mode: 'insensitive' } },
              { orderId: { contains: search, mode: 'insensitive' } },
              {
                user: {
                  displayName: { contains: search, mode: 'insensitive' },
                },
              },
              {
                user: {
                  credentials: {
                    some: {
                      provider: CredentialProvider.EMAIL,
                      identifier: { contains: search, mode: 'insensitive' },
                    },
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.supportTicket.findMany({
        where,
        select: SUPPORT_TICKET_SUMMARY_SELECT,
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.supportTicket.count({ where }),
    ]);

    return toCappedNumberedPage(rows.map(SupportTicketMapper.toDomainSummary), {
      page,
      limit,
      total,
    });
  }

  async countByStatus(): Promise<SupportTicketStatusCounts> {
    const grouped = await this.prisma.supportTicket.groupBy({
      by: ['status'],
      _count: { _all: true },
    });

    const base = Object.fromEntries(
      ALL_SUPPORT_TICKET_STATUSES.map((status) => [status, 0]),
    ) as Record<SupportTicketStatus, number>;

    let total = 0;
    for (const row of grouped) {
      base[row.status as SupportTicketStatus] = row._count._all;
      total += row._count._all;
    }
    return { ...base, total };
  }

  async claimAtomic(
    ticketId: string,
    staffId: string,
  ): Promise<ClaimTicketResult> {
    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "SupportTicket"
        SET "assignedToId" = ${staffId},
            "status" = CASE
              WHEN "status" = ${SupportTicketStatus.OPEN}::"SupportTicketStatus"
              THEN ${SupportTicketStatus.IN_PROGRESS}::"SupportTicketStatus"
              ELSE "status"
            END,
            "version" = "version" + 1,
            "updatedAt" = ${DATABASE_NOW}
        WHERE "id" = ${ticketId}
          AND "assignedToId" IS NULL
          AND "status" <> ${SupportTicketStatus.CLOSED}::"SupportTicketStatus"
        RETURNING "id"`;

      const row = await tx.supportTicket.findUnique({
        where: { id: ticketId },
        select: SUPPORT_TICKET_DETAIL_SELECT,
      });
      if (!row) return { outcome: ClaimTicketOutcome.NOT_FOUND };

      const ticket = SupportTicketMapper.toDomainDetail(row);
      if (changed.length > 0 || ticket.assignedToId === staffId) {
        return { outcome: ClaimTicketOutcome.CLAIMED, ticket };
      }
      if (ticket.status === SupportTicketStatus.CLOSED) {
        return { outcome: ClaimTicketOutcome.CLOSED, ticket };
      }
      return { outcome: ClaimTicketOutcome.ALREADY_CLAIMED_BY_OTHER, ticket };
    });
  }

  async appendStaffReplyAtomic(params: {
    ticketId: string;
    staffId: string;
    expectedVersion: number;
    nextStatus: SupportTicketStatus;
    isInternal?: boolean;
    message: SupportTicketMessage;
  }): Promise<StaffReplyResult> {
    const isInternal = Boolean(params.isInternal || params.message.isInternal);
    const resolves = isResolvedOrClosedStatus(params.nextStatus);

    return this.prisma.$transaction(async (tx) => {
      const changed = isInternal
        ? await tx.$queryRaw<{ id: string }[]>`
            UPDATE "SupportTicket"
            SET "version" = "version" + 1,
                "updatedAt" = ${DATABASE_NOW}
            WHERE "id" = ${params.ticketId}
              AND "status" <> ${SupportTicketStatus.CLOSED}::"SupportTicketStatus"
              AND "version" = ${params.expectedVersion}
            RETURNING "id"`
        : await tx.$queryRaw<{ id: string }[]>`
            UPDATE "SupportTicket"
            SET "status" = ${params.nextStatus}::"SupportTicketStatus",
                "assignedToId" = COALESCE("assignedToId", ${params.staffId}),
                "lastRepliedAt" = ${DATABASE_NOW},
                "resolvedAt" = CASE
                  WHEN ${resolves}::boolean THEN COALESCE("resolvedAt", ${DATABASE_NOW})
                  ELSE NULL
                END,
                "version" = "version" + 1,
                "updatedAt" = ${DATABASE_NOW}
            WHERE "id" = ${params.ticketId}
              AND ("assignedToId" IS NULL OR "assignedToId" = ${params.staffId})
              AND "status" <> ${SupportTicketStatus.CLOSED}::"SupportTicketStatus"
              AND "version" = ${params.expectedVersion}
            RETURNING "id"`;

      if (changed.length === 0) {
        const current = await tx.supportTicket.findUnique({
          where: { id: params.ticketId },
          select: SUPPORT_TICKET_DETAIL_SELECT,
        });
        if (!current) return { outcome: StaffReplyOutcome.NOT_FOUND };
        const ticket = SupportTicketMapper.toDomainDetail(current);
        if (ticket.status === SupportTicketStatus.CLOSED) {
          return { outcome: StaffReplyOutcome.CLOSED, ticket };
        }
        if (
          !isInternal &&
          ticket.assignedToId !== null &&
          ticket.assignedToId !== params.staffId
        ) {
          return {
            outcome: StaffReplyOutcome.ALREADY_CLAIMED_BY_OTHER,
            ticket,
          };
        }
        return { outcome: StaffReplyOutcome.VERSION_CONFLICT };
      }

      await tx.supportTicketMessage.create({
        data: {
          id: params.message.id,
          ticketId: params.ticketId,
          senderType: params.message
            .senderType as unknown as PrismaSupportSenderType,
          senderId: params.message.senderId,
          senderName: params.message.senderName,
          body: params.message.body,
          attachments: [...params.message.attachments],
          isInternal,
        },
      });

      const updated = await tx.supportTicket.findUniqueOrThrow({
        where: { id: params.ticketId },
        select: SUPPORT_TICKET_DETAIL_SELECT,
      });

      // Bảo mật tuyệt đối: chỉ phát OutboxEvent cho phản hồi công khai, KHÔNG phát cho ghi chú nội bộ
      if (!isInternal) {
        await this.writeOutboxEvent(
          tx,
          supportStaffRepliedEvent({
            ticketId: updated.id,
            ticketCode: updated.ticketCode,
            userId: updated.userId,
            staffId: params.staffId,
            staffName: params.message.senderName,
            subject: updated.subject,
            messageId: params.message.id,
            body: params.message.body,
          }),
        );
      }

      return {
        outcome: StaffReplyOutcome.REPLIED,
        ticket: SupportTicketMapper.toDomainDetail(updated),
      };
    });
  }

  async appendCustomerReplyAtomic(params: {
    ticketId: string;
    userId: string;
    expectedVersion: number;
    nextStatus: SupportTicketStatus;
    message: SupportTicketMessage;
  }): Promise<CustomerReplyResult> {
    const clearsResolved = params.nextStatus === SupportTicketStatus.OPEN;

    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "SupportTicket"
        SET "status" = ${params.nextStatus}::"SupportTicketStatus",
            "lastRepliedAt" = ${DATABASE_NOW},
            "resolvedAt" = CASE WHEN ${clearsResolved}::boolean THEN NULL ELSE "resolvedAt" END,
            "version" = "version" + 1,
            "updatedAt" = ${DATABASE_NOW}
        WHERE "id" = ${params.ticketId}
          AND "userId" = ${params.userId}
          AND "status" <> ${SupportTicketStatus.CLOSED}::"SupportTicketStatus"
          AND "version" = ${params.expectedVersion}
        RETURNING "id"`;

      if (changed.length === 0) {
        const current = await tx.supportTicket.findUnique({
          where: { id: params.ticketId },
          select: { status: true },
        });
        if (!current) return { outcome: CustomerReplyOutcome.NOT_FOUND };
        if (
          (current.status as SupportTicketStatus) === SupportTicketStatus.CLOSED
        ) {
          return { outcome: CustomerReplyOutcome.CLOSED };
        }
        return { outcome: CustomerReplyOutcome.VERSION_CONFLICT };
      }

      await tx.supportTicketMessage.create({
        data: {
          id: params.message.id,
          ticketId: params.ticketId,
          senderType: params.message
            .senderType as unknown as PrismaSupportSenderType,
          senderId: params.message.senderId,
          senderName: params.message.senderName,
          body: params.message.body,
          attachments: [...params.message.attachments],
          isInternal: false,
        },
      });

      const updated = await tx.supportTicket.findUniqueOrThrow({
        where: { id: params.ticketId },
        select: SUPPORT_TICKET_CUSTOMER_DETAIL_SELECT,
      });

      await this.writeOutboxEvent(
        tx,
        supportCustomerRepliedEvent({
          ticketId: updated.id,
          ticketCode: updated.ticketCode,
          userId: updated.userId,
          assignedToId: updated.assignedToId,
          subject: updated.subject,
          senderName: params.message.senderName,
          messageId: params.message.id,
          body: params.message.body,
        }),
      );

      return {
        outcome: CustomerReplyOutcome.REPLIED,
        ticket: SupportTicketMapper.toDomainDetail(updated),
      };
    });
  }

  async updateByAdminAtomic(params: {
    ticketId: string;
    expectedVersion: number;
    status?: SupportTicketStatus;
    priority?: SupportTicketPriority;
    assignedToId?: string | null;
    actorId?: string;
  }): Promise<SupportTicket | null> {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.supportTicket.findUnique({
        where: { id: params.ticketId },
        select: { status: true, assignedToId: true },
      });
      if (!before) return null;

      const now = new Date();
      const statusData =
        params.status !== undefined
          ? {
              status: params.status as unknown as PrismaSupportTicketStatus,
              resolvedAt: isResolvedOrClosedStatus(params.status) ? now : null,
            }
          : {};

      const updated = await tx.supportTicket.updateMany({
        where: {
          id: params.ticketId,
          version: params.expectedVersion,
        },
        data: {
          ...statusData,
          ...(params.priority !== undefined
            ? {
                priority:
                  params.priority as unknown as PrismaSupportTicketPriority,
              }
            : {}),
          ...(params.assignedToId !== undefined
            ? { assignedToId: params.assignedToId }
            : {}),
          version: { increment: 1 },
        },
      });

      if (updated.count === 0) return null;

      const row = await tx.supportTicket.findUniqueOrThrow({
        where: { id: params.ticketId },
        select: SUPPORT_TICKET_DETAIL_SELECT,
      });

      const previousStatus = before.status as unknown as SupportTicketStatus;
      const nextStatus = row.status as unknown as SupportTicketStatus;
      const resolvedOrClosedChanged =
        nextStatus !== previousStatus && isResolvedOrClosedStatus(nextStatus);
      const newlyAssignedToOtherStaff =
        row.assignedToId !== null &&
        row.assignedToId !== before.assignedToId &&
        row.assignedToId !== (params.actorId ?? null);

      if (resolvedOrClosedChanged || newlyAssignedToOtherStaff) {
        await this.writeOutboxEvent(
          tx,
          supportTicketUpdatedEvent({
            ticketId: row.id,
            ticketCode: row.ticketCode,
            userId: row.userId,
            subject: row.subject,
            previousStatus,
            status: nextStatus,
            previousAssignedToId: before.assignedToId,
            assignedToId: row.assignedToId,
            actorId: params.actorId ?? null,
          }),
        );
      }

      return SupportTicketMapper.toDomainDetail(row);
    });
  }

  private writeOutboxEvent(
    tx: Prisma.TransactionClient,
    event: SupportOutboxEventDraft,
  ) {
    return tx.outboxEvent.create({
      data: {
        id: event.id,
        type: event.type,
        aggregateId: event.aggregateId,
        payload: event.payload as Prisma.InputJsonValue,
      },
    });
  }
}
