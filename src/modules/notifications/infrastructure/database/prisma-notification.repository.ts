import { Injectable } from '@nestjs/common';
import {
  NotificationScope as PrismaNotificationScope,
  type Prisma,
} from '@prisma/client';
import {
  CURSOR_DEFAULT_PAGE_SIZE,
  CURSOR_MAX_PAGE_SIZE,
  CursorTokenUtil,
  PrismaService,
} from '@/core/index.js';
import {
  Notification,
  type CreateNotificationDraft,
  type INotificationRepository,
  type ListNotificationsCriteria,
  type MarkAllReadResult,
  type MarkReadResult,
  type NotificationCursorPage,
  type NotificationScope,
} from '../../domain/index.js';

interface RawInsertedNotificationRow {
  id: string;
  userId: string;
  scope: string;
  category: string;
  type: string;
  targetType: string;
  targetId: string;
  title: string;
  body: string;
  payload: unknown;
  dedupeKey: string | null;
  readAt: Date | null;
  createdAt: Date;
}

@Injectable()
export class PrismaNotificationRepository implements INotificationRepository {
  constructor(private readonly prisma: PrismaService) {}

  async insertManyReturningInserted(
    drafts: readonly CreateNotificationDraft[],
  ): Promise<Notification[]> {
    if (drafts.length === 0) return [];

    const ids: string[] = [];
    const userIds: string[] = [];
    const scopes: string[] = [];
    const categories: string[] = [];
    const types: string[] = [];
    const targetTypes: string[] = [];
    const targetIds: string[] = [];
    const titles: string[] = [];
    const bodies: string[] = [];
    const payloads: string[] = [];
    const dedupeKeys: Array<string | null> = [];

    for (const d of drafts) {
      ids.push(d.id);
      userIds.push(d.userId);
      scopes.push(d.scope);
      categories.push(d.category);
      types.push(d.type);
      targetTypes.push(d.targetType);
      targetIds.push(d.targetId);
      titles.push(d.title);
      bodies.push(d.body);
      payloads.push(JSON.stringify(d.payload ?? {}));
      dedupeKeys.push(d.dedupeKey);
    }

    const rows = await this.prisma.$queryRaw<RawInsertedNotificationRow[]>`
      INSERT INTO "Notification" (
        "id",
        "userId",
        "scope",
        "category",
        "type",
        "targetType",
        "targetId",
        "title",
        "body",
        "payload",
        "dedupeKey"
      )
      SELECT
        v."id",
        v."userId",
        v."scope"::"NotificationScope",
        v."category",
        v."type",
        v."targetType",
        v."targetId",
        v."title",
        v."body",
        v."payload"::jsonb,
        v."dedupeKey"
      FROM UNNEST(
        ${ids}::text[],
        ${userIds}::text[],
        ${scopes}::text[],
        ${categories}::text[],
        ${types}::text[],
        ${targetTypes}::text[],
        ${targetIds}::text[],
        ${titles}::text[],
        ${bodies}::text[],
        ${payloads}::text[],
        ${dedupeKeys}::text[]
      ) AS v(
        "id",
        "userId",
        "scope",
        "category",
        "type",
        "targetType",
        "targetId",
        "title",
        "body",
        "payload",
        "dedupeKey"
      )
      ON CONFLICT ("userId", "dedupeKey") DO NOTHING
      RETURNING
        "id",
        "userId",
        "scope"::text AS "scope",
        "category",
        "type",
        "targetType",
        "targetId",
        "title",
        "body",
        "payload",
        "dedupeKey",
        "readAt",
        "createdAt"`;

    return rows.map((row) => this.toDomain(row));
  }

  async listByUserKeyset(
    criteria: ListNotificationsCriteria,
  ): Promise<NotificationCursorPage> {
    const limit = Math.min(
      Math.max(Math.trunc(criteria.limit ?? CURSOR_DEFAULT_PAGE_SIZE), 1),
      CURSOR_MAX_PAGE_SIZE,
    );
    const prismaScope = criteria.scope as PrismaNotificationScope;

    const filterHash = CursorTokenUtil.computeFilterHash({
      category: criteria.category ?? 'ALL',
      unreadOnly: Boolean(criteria.unreadOnly),
    });
    const parsed = CursorTokenUtil.parse(criteria.cursor, {
      expectedFilterHash: filterHash,
    });

    const where: Prisma.NotificationWhereInput = {
      userId: criteria.userId,
      scope: prismaScope,
      ...(criteria.category ? { category: criteria.category } : {}),
      ...(criteria.unreadOnly ? { readAt: null } : {}),
    };

    if (parsed) {
      let anchorCreatedAt = parsed.createdAt;
      if (!anchorCreatedAt) {
        const anchorRow = await this.prisma.notification.findFirst({
          where: {
            id: parsed.id,
            userId: criteria.userId,
            scope: prismaScope,
          },
          select: { createdAt: true },
        });
        anchorCreatedAt = anchorRow?.createdAt;
      }

      if (anchorCreatedAt) {
        where.OR = [
          { createdAt: { lt: anchorCreatedAt } },
          { createdAt: anchorCreatedAt, id: { lt: parsed.id } },
        ];
      } else {
        return {
          data: [],
          meta: {
            hasMore: false,
            nextCursor: null,
          },
        };
      }
    }

    const rows = await this.prisma.notification.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const entities = rows.map((row) => this.toDomain(row));
    return CursorTokenUtil.toPage(
      entities,
      limit,
      (item) => ({ id: item.id, createdAt: item.createdAt }),
      { filterHash },
    );
  }

  countUnread(userId: string, scope: NotificationScope): Promise<number> {
    return this.prisma.notification.count({
      where: {
        userId,
        scope: scope as PrismaNotificationScope,
        readAt: null,
      },
    });
  }

  async markRead(params: {
    id: string;
    userId: string;
    scope: NotificationScope;
  }): Promise<MarkReadResult> {
    const prismaScope = params.scope as PrismaNotificationScope;
    const existing = await this.prisma.notification.findFirst({
      where: {
        id: params.id,
        userId: params.userId,
        scope: prismaScope,
      },
      select: { id: true, readAt: true },
    });

    if (!existing) {
      return {
        found: false,
        id: params.id,
        readAt: null,
        unreadCount: await this.countUnread(params.userId, params.scope),
      };
    }

    let readAt = existing.readAt;
    if (!readAt) {
      const now = new Date();
      await this.prisma.notification.updateMany({
        where: {
          id: params.id,
          userId: params.userId,
          scope: prismaScope,
          readAt: null,
        },
        data: { readAt: now },
      });
      const refreshed = await this.prisma.notification.findUnique({
        where: { id: params.id },
        select: { readAt: true },
      });
      readAt = refreshed?.readAt ?? now;
    }

    const unreadCount = await this.countUnread(params.userId, params.scope);
    return {
      found: true,
      id: existing.id,
      readAt,
      unreadCount,
    };
  }

  async markAllRead(params: {
    userId: string;
    scope: NotificationScope;
    category?: string;
  }): Promise<MarkAllReadResult> {
    const now = new Date();
    const result = await this.prisma.notification.updateMany({
      where: {
        userId: params.userId,
        scope: params.scope as PrismaNotificationScope,
        readAt: null,
        ...(params.category ? { category: params.category } : {}),
      },
      data: { readAt: now },
    });

    const unreadCount = await this.countUnread(params.userId, params.scope);
    return {
      updatedCount: result.count,
      readAt: now,
      unreadCount,
    };
  }

  private toDomain(row: {
    id: string;
    userId: string;
    scope: string;
    category: string;
    type: string;
    targetType: string;
    targetId: string;
    title: string;
    body: string;
    payload: unknown;
    dedupeKey: string | null;
    readAt: Date | null;
    createdAt: Date;
  }): Notification {
    const payload =
      row.payload &&
      typeof row.payload === 'object' &&
      !Array.isArray(row.payload)
        ? (row.payload as Record<string, unknown>)
        : {};

    return Notification.reconstitute({
      id: row.id,
      userId: row.userId,
      scope: row.scope as NotificationScope,
      category: row.category,
      type: row.type,
      targetType: row.targetType,
      targetId: row.targetId,
      title: row.title,
      body: row.body,
      payload,
      dedupeKey: row.dedupeKey,
      readAt: row.readAt,
      createdAt: row.createdAt,
    });
  }
}
