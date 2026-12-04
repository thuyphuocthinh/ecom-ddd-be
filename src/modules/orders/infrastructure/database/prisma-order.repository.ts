import { Injectable, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import {
  PrismaService,
  CursorTokenUtil,
  toOrderId,
  type CursorPage,
  type CursorPageMeta,
  type ParsedCursor,
  type OrderId,
  TieredCacheService,
  RedisService,
  CACHE,
  HashUtil,
} from '@/core/index.js';
import {
  ALL_ORDER_STATUSES,
  Order,
  OrderAlreadyExistsError,
  OrderStatus,
  TIMELINE_COLUMN,
  type IOrderRepository,
  type OrderListFilters,
  type OrderStatusCounts,
  type OutboxEventDraft,
  type TransitionOptions,
} from '../../domain/index.js';
import {
  OrderMapper,
  type PrismaOrderWithItems,
} from './mappers/order.mapper.js';

// Times in the database are UTC wall time without a time zone, and `now()` is a timestamptz that
// Postgres would convert with the session's time zone before comparing, so the database clock is
// always taken as UTC wall time to be comparable with the stored times.
const DATABASE_NOW = Prisma.sql`(now() AT TIME ZONE 'UTC')`;

const ORDER_WITH_DETAILS_INCLUDE = {
  items: true,
  payments: {
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, status: true, amount: true, createdAt: true },
  },
} satisfies Prisma.OrderInclude;

/**
 * Orders in Postgres. Everything that writes is ONE short transaction that touches Postgres and
 * nothing else, so a connection is held for a few statements only. Every change of status is a
 * single conditional UPDATE (`WHERE status = <old>`): when two of them reach the same order
 * together, Postgres lets one change the row and the other finds nothing left to change.
 */
@Injectable()
export class PrismaOrderRepository implements IOrderRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly tieredCache?: TieredCacheService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async findById(orderId: string): Promise<Order | null> {
    const row = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: ORDER_WITH_DETAILS_INCLUDE,
    });
    return row ? OrderMapper.toDomain(row) : null;
  }

  async findByIdForUser(
    userId: string,
    orderId: string,
  ): Promise<Order | null> {
    const row = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      include: ORDER_WITH_DETAILS_INCLUDE,
    });
    return row ? OrderMapper.toDomain(row) : null;
  }

  async listByUser(
    userId: string,
    limit: number,
    cursor?: string | ParsedCursor<OrderId>,
    filters: OrderListFilters = {},
  ): Promise<CursorPage<Order> | null> {
    // Chuẩn hóa con trỏ
    const parsed: ParsedCursor<OrderId> | null =
      typeof cursor === 'object' && cursor !== null
        ? cursor
        : CursorTokenUtil.parse<OrderId>(cursor as string | undefined);

    let cacheKey: string | null = null;
    if (this.tieredCache && this.redis) {
      try {
        const version = await this.redis.getVersion(
          CACHE.ORDER.TRACKERS.USER_ORDERS(userId),
        );
        // Dùng HashUtil.md5() thay vì gọi thủ công createHash('md5') lặp lại
        const filterHash = HashUtil.md5({
          limit,
          cursor: parsed?.id ?? cursor,
          filters,
        });
        cacheKey = CACHE.ORDER.KEYS.USER_ORDERS_PAGE(
          userId,
          version,
          filterHash,
        );

        // Khai báo kiểu tường minh 100%, KHÔNG dùng any
        const cached = await this.tieredCache.get<{
          rawRows: PrismaOrderWithItems[];
          meta: CursorPageMeta;
        }>(cacheKey);

        if (cached) {
          return {
            data: cached.rawRows.map(OrderMapper.toDomain),
            meta: cached.meta,
          };
        }
      } catch {
        // Fallback to direct DB query on cache error
      }
    }

    if (cursor !== undefined) {
      // Xác nhận quyền sở hữu của con trỏ: Người dùng không được phép thăm dò đơn hàng của người khác
      const anchorId = parsed ? parsed.id : (cursor as string);
      const own = await this.prisma.order.findFirst({
        where: { id: anchorId, userId },
        select: { id: true },
      });
      if (!own) return null;
    }

    // Xây dựng điều kiện Keyset Pagination tận dụng Composite Index (createdAt DESC, id DESC)
    const keysetCondition =
      parsed && !parsed.isLegacy && parsed.createdAt
        ? {
            OR: [
              { createdAt: { lt: parsed.createdAt } },
              {
                createdAt: { equals: parsed.createdAt },
                id: { lt: parsed.id },
              },
            ],
          }
        : undefined;

    const baseWhere = this.listWhere(userId, filters);
    const finalWhere: Prisma.OrderWhereInput = keysetCondition
      ? { AND: [baseWhere, keysetCondition] }
      : baseWhere;

    const rows = await this.prisma.order.findMany({
      where: finalWhere,
      include: ORDER_WITH_DETAILS_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      // Fallback cho Legacy ID (chưa phải Opaque Token): Dùng prisma cursor skip 1
      ...(parsed?.isLegacy && parsed.id
        ? { cursor: { id: parsed.id }, skip: 1 }
        : {}),
    });

    const filterHash = CursorTokenUtil.computeFilterHash(filters);
    const page = CursorTokenUtil.toPage(
      rows,
      limit,
      (row) => ({ id: toOrderId(row.id), createdAt: row.createdAt }),
      { filterHash },
    );

    if (cacheKey && this.tieredCache) {
      void this.tieredCache.set(
        cacheKey,
        { rawRows: rows.slice(0, limit), meta: page.meta },
        {
          l1TtlMs: 5000,
          l2TtlSec: CACHE.ORDER.SETTINGS.USER_ORDERS_TTL,
        },
      );
    }

    return { data: page.data.map(OrderMapper.toDomain), meta: page.meta };
  }

  async countByStatus(
    userId: string,
    filters: OrderListFilters = {},
  ): Promise<OrderStatusCounts> {
    let cacheKey: string | null = null;
    if (this.tieredCache && this.redis) {
      try {
        const version = await this.redis.getVersion(
          CACHE.ORDER.TRACKERS.USER_ORDERS(userId),
        );
        // Tái sử dụng HashUtil.md5() sạch sẽ, nhất quán
        const filterHash = HashUtil.md5(filters);
        cacheKey = CACHE.ORDER.KEYS.USER_ORDERS_COUNTS(
          userId,
          version,
          filterHash,
        );

        const cached = await this.tieredCache.get<OrderStatusCounts>(cacheKey);
        if (cached) return cached;
      } catch {
        // Fallback to direct DB query on cache error
      }
    }

    const rows = await this.prisma.order.groupBy({
      by: ['status'],
      where: this.listWhere(userId, { ...filters, statuses: undefined }),
      _count: { _all: true },
    });
    const counts = Object.fromEntries(
      ALL_ORDER_STATUSES.map((status) => [status, 0]),
    ) as OrderStatusCounts;
    for (const row of rows) counts[row.status as OrderStatus] = row._count._all;

    if (cacheKey && this.tieredCache) {
      void this.tieredCache.set(cacheKey, counts, {
        l1TtlMs: 5000,
        l2TtlSec: CACHE.ORDER.SETTINGS.USER_ORDERS_TTL,
      });
    }

    return counts;
  }

  /**
   * The `where` of the list and of the count. It ALWAYS starts from the caller's own orders, so no
   * filter can ever reach an order of somebody else.
   */
  private listWhere(
    userId: string,
    filters: OrderListFilters,
  ): Prisma.OrderWhereInput {
    const { statuses, createdFrom, createdTo, code } = filters;
    return {
      userId,
      ...(statuses && statuses.length > 0
        ? { status: { in: [...statuses] } }
        : {}),
      ...(createdFrom || createdTo
        ? {
            createdAt: {
              ...(createdFrom ? { gte: createdFrom } : {}),
              ...(createdTo ? { lte: createdTo } : {}),
            },
          }
        : {}),
      ...(code ? { id: { startsWith: code } } : {}),
    };
  }

  async create(order: Order, event: OutboxEventDraft): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      try {
        await tx.order.create({
          data: {
            id: order.id,
            userId: order.userId,
            idempotencyKey: order.idempotencyKey,
            paymentMethod: order.paymentMethod,
            status: order.status,
            version: order.version,
            stockReturnPending: order.stockReturnPending,
            voucherId: order.voucherId,
            voucherCode: order.voucherCode,
            discountAmount: order.discountAmount,
            voucherReturnPending: order.voucherReturnPending,
            total: order.total,
            shippingFee: order.shippingFee,
            shippingAddress:
              order.shippingAddress as unknown as Prisma.InputJsonValue,
            expiresAt: order.expiresAt,
            createdAt: order.createdAt,
            updatedAt: order.updatedAt,
            items: {
              create: order.items.map((item) => ({
                id: randomUUID(),
                skuId: item.skuId,
                productName: item.productName,
                thumbnail: item.thumbnail,
                attributes: item.attributes as Prisma.InputJsonValue,
                unitPrice: item.unitPrice,
                quantity: item.quantity,
                lineTotal: item.lineTotal,
              })),
            },
          },
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new OrderAlreadyExistsError(order.id);
        }
        throw error;
      }
      // Any failure here (a duplicate event id, a lost connection) undoes the order as well
      await this.writeEvent(tx, event);
    });

    if (this.redis) {
      try {
        await this.redis.bumpVersion(
          CACHE.ORDER.TRACKERS.USER_ORDERS(order.userId),
        );
      } catch {
        // Non-blocking cache tracker bump
      }
    }
  }

  async transition(
    orderId: string,
    from: OrderStatus,
    to: OrderStatus,
    events: OutboxEventDraft | OutboxEventDraft[],
    options: TransitionOptions = {},
  ): Promise<Order | null> {
    const updatedOrder = await this.prisma.$transaction(async (tx) => {
      const flag = options.stockReturnPending === true;
      // An order that closes with a voucher owes that voucher its use back
      const closes = to === OrderStatus.CANCELLED || to === OrderStatus.EXPIRED;
      // The time as text with its zone, turned into the UTC wall time the column holds
      const setExpiry = options.expiresAt
        ? Prisma.sql`"expiresAt" = (${options.expiresAt.toISOString()}::timestamptz AT TIME ZONE 'UTC'),`
        : Prisma.empty;
      // When the order reaches this status, by the database clock. The column name comes from a
      // fixed table, never from anything a user sent.
      const timeColumn = TIMELINE_COLUMN[to];
      const setTime = timeColumn
        ? Prisma.sql`${Prisma.raw(`"${timeColumn}"`)} = ${DATABASE_NOW},`
        : Prisma.empty;
      const changed = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "Order"
        SET "status" = ${to}::"OrderStatus",
            "version" = "version" + 1,
            "stockReturnPending" = ("stockReturnPending" OR ${flag}::boolean),
            "voucherReturnPending" = ("voucherReturnPending" OR (${closes}::boolean AND "voucherId" IS NOT NULL)),
            ${setExpiry}
            ${setTime}
            "updatedAt" = ${DATABASE_NOW}
        WHERE "id" = ${orderId} AND "status" = ${from}::"OrderStatus"
        RETURNING "id"`;
      if (changed.length === 0) return null;

      const eventList = Array.isArray(events) ? events : [events];
      for (const ev of eventList) {
        await this.writeEvent(tx, ev);
      }
      const row = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: ORDER_WITH_DETAILS_INCLUDE,
      });
      return OrderMapper.toDomain(row);
    });

    if (updatedOrder && this.redis) {
      try {
        await this.redis.bumpVersion(
          CACHE.ORDER.TRACKERS.USER_ORDERS(updatedOrder.userId),
        );
      } catch {
        // Non-blocking cache tracker bump
      }
    }

    return updatedOrder;
  }

  async findDueOnlineIds(limit: number): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Order"
      WHERE "status" = 'PENDING' AND "paymentMethod" = 'ONLINE'
        AND "expiresAt" <= ${DATABASE_NOW}
      ORDER BY "expiresAt"
      LIMIT ${limit}`;
    return rows.map((row) => row.id);
  }

  async findStuckPaymentOrderIds(
    olderThanSeconds: number,
    limit: number,
  ): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Order"
      WHERE "status" = 'PAYMENT_PROCESSING' AND "paymentMethod" = 'ONLINE'
        AND "updatedAt" <= ${DATABASE_NOW} - make_interval(secs => ${olderThanSeconds})
      ORDER BY "updatedAt"
      LIMIT ${limit}`;
    return rows.map((row) => row.id);
  }

  async findPendingCodIds(
    olderThanSeconds: number,
    limit: number,
  ): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Order"
      WHERE "status" = 'PENDING' AND "paymentMethod" = 'COD'
        AND "createdAt" <= ${DATABASE_NOW} - make_interval(secs => ${olderThanSeconds})
      ORDER BY "createdAt"
      LIMIT ${limit}`;
    return rows.map((row) => row.id);
  }

  async findStockReturnPendingIds(
    olderThanSeconds: number,
    limit: number,
  ): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Order"
      WHERE "status" = 'CANCELLED' AND "stockReturnPending" = true
        AND "updatedAt" <= ${DATABASE_NOW} - make_interval(secs => ${olderThanSeconds})
      ORDER BY "updatedAt"
      LIMIT ${limit}`;
    return rows.map((row) => row.id);
  }

  async clearStockReturnPending(orderId: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE "Order"
      SET "stockReturnPending" = false, "updatedAt" = ${DATABASE_NOW}
      WHERE "id" = ${orderId} AND "stockReturnPending" = true`;
  }

  async findVoucherReturnPendingIds(
    olderThanSeconds: number,
    limit: number,
  ): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Order"
      WHERE "voucherReturnPending" = true
        AND "updatedAt" <= ${DATABASE_NOW} - make_interval(secs => ${olderThanSeconds})
      ORDER BY "updatedAt"
      LIMIT ${limit}`;
    return rows.map((row) => row.id);
  }

  async clearVoucherReturnPending(orderId: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE "Order"
      SET "voucherReturnPending" = false, "updatedAt" = ${DATABASE_NOW}
      WHERE "id" = ${orderId} AND "voucherReturnPending" = true`;
  }

  private writeEvent(tx: Prisma.TransactionClient, event: OutboxEventDraft) {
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
