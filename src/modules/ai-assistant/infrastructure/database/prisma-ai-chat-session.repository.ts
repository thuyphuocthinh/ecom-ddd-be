import { Injectable } from '@nestjs/common';
import { Prisma, type AiChatScope as PrismaAiChatScope } from '@prisma/client';
import {
  parseDefensivePagination,
  PrismaService,
  toCappedNumberedPage,
  type NumberedPage,
} from '@/core/index.js';
import {
  AiChatScope,
  type AiChatSessionOwnerRecord,
  type AiChatSessionSummary,
  type ArchiveAiChatSessionCriteria,
  type IAiChatSessionRepository,
  type ListAiChatSessionsCriteria,
  type RecordAiChatTurnInput,
  type RenameAiChatSessionCriteria,
} from '../../domain/types/ai-chat-session.types.js';

const DATABASE_NOW = Prisma.sql`(now() AT TIME ZONE 'UTC')`;

const SESSION_SUMMARY_SELECT = {
  id: true,
  scope: true,
  domain: true,
  title: true,
  lastMessagePreview: true,
  messageCount: true,
  lastActiveAt: true,
  createdAt: true,
} as const;

type SessionSummaryRow = Prisma.AiChatSessionGetPayload<{
  select: typeof SESSION_SUMMARY_SELECT;
}>;

function mapSummary(row: SessionSummaryRow): AiChatSessionSummary {
  return {
    id: row.id,
    scope: row.scope as unknown as AiChatScope,
    domain: row.domain,
    title: row.title,
    lastMessagePreview: row.lastMessagePreview,
    messageCount: row.messageCount,
    lastActiveAt: row.lastActiveAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class PrismaAiChatSessionRepository implements IAiChatSessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsertTurn(
    input: RecordAiChatTurnInput & {
      title: string;
      lastMessagePreview: string | null;
    },
  ): Promise<void> {
    const domain = input.domain ?? null;

    await this.prisma.$executeRaw`
      INSERT INTO "AiChatSession" (
        "id",
        "userId",
        "scope",
        "domain",
        "title",
        "lastMessagePreview",
        "messageCount",
        "lastActiveAt",
        "archivedAt",
        "createdAt",
        "updatedAt"
      )
      VALUES (
        ${input.sessionId},
        ${input.userId},
        ${input.scope}::"AiChatScope",
        ${domain},
        ${input.title},
        ${input.lastMessagePreview},
        1,
        ${DATABASE_NOW},
        NULL,
        ${DATABASE_NOW},
        ${DATABASE_NOW}
      )
      ON CONFLICT ("id") DO UPDATE SET
        "domain" = COALESCE(EXCLUDED."domain", "AiChatSession"."domain"),
        "lastMessagePreview" = COALESCE(EXCLUDED."lastMessagePreview", "AiChatSession"."lastMessagePreview"),
        "messageCount" = "AiChatSession"."messageCount" + 1,
        "lastActiveAt" = ${DATABASE_NOW},
        "archivedAt" = NULL,
        "updatedAt" = ${DATABASE_NOW}
      WHERE "AiChatSession"."userId" = EXCLUDED."userId"
        AND "AiChatSession"."scope" = EXCLUDED."scope"`;
  }

  async findOwnerById(
    sessionId: string,
  ): Promise<AiChatSessionOwnerRecord | null> {
    const row = await this.prisma.aiChatSession.findUnique({
      where: { id: sessionId },
      select: { id: true, userId: true, scope: true },
    });
    if (!row) return null;
    return {
      id: row.id,
      userId: row.userId,
      scope: row.scope as unknown as AiChatScope,
    };
  }

  async listByUser(
    criteria: ListAiChatSessionsCriteria,
  ): Promise<NumberedPage<AiChatSessionSummary>> {
    const { page, limit, skip } = parseDefensivePagination(criteria, {
      defaultLimit: 20,
      maxLimit: 50,
    });
    const search = criteria.q?.trim();

    const where: Prisma.AiChatSessionWhereInput = {
      userId: criteria.userId,
      scope: criteria.scope as unknown as PrismaAiChatScope,
      archivedAt: null,
      ...(criteria.domain ? { domain: criteria.domain } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: 'insensitive' } },
              { lastMessagePreview: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.aiChatSession.findMany({
        where,
        select: SESSION_SUMMARY_SELECT,
        orderBy: [{ lastActiveAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.aiChatSession.count({ where }),
    ]);

    return toCappedNumberedPage(rows.map(mapSummary), { page, limit, total });
  }

  async renameByUser(
    criteria: RenameAiChatSessionCriteria,
  ): Promise<AiChatSessionSummary | null> {
    const updated = await this.prisma.aiChatSession.updateMany({
      where: {
        id: criteria.sessionId,
        userId: criteria.userId,
        scope: criteria.scope as unknown as PrismaAiChatScope,
        archivedAt: null,
      },
      data: {
        title: criteria.title,
      },
    });
    if (updated.count === 0) return null;

    const row = await this.prisma.aiChatSession.findUnique({
      where: { id: criteria.sessionId },
      select: SESSION_SUMMARY_SELECT,
    });
    return row ? mapSummary(row) : null;
  }

  async archiveByUser(
    criteria: ArchiveAiChatSessionCriteria,
  ): Promise<boolean> {
    const result = await this.prisma.aiChatSession.updateMany({
      where: {
        id: criteria.sessionId,
        userId: criteria.userId,
        scope: criteria.scope as unknown as PrismaAiChatScope,
        archivedAt: null,
      },
      data: {
        archivedAt: new Date(),
      },
    });
    return result.count > 0;
  }
}
