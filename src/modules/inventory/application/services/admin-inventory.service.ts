import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, ReservationStatus } from '@prisma/client';
import {
  PrismaService,
  LockService,
  StringUtil,
  parseDefensivePagination,
  toCappedNumberedPage,
  toSkuCode,
  CsvUtil,
  InventoryErrorCodes,
  type NumberedPage,
} from '@/core/index.js';
import {
  InventoryDomainException,
  type IAvailabilityStore,
  type IStockRepository,
} from '../../domain/index.js';
import {
  InventoryStockFilter,
  type AdminInventoryFilter,
  type AdminInventoryItem,
  type AdminInventoryStats,
  type AdminStockAdjustment,
} from '../admin-inventory.types.js';
import { stockLockName } from './stock-lock.js';

export const LOW_STOCK_THRESHOLD = 10;

export interface SkuStockSnapshot {
  skuId: string;
  skuCode: string;
  onHand: number;
  reserved: number;
  available: number;
  isLowStock: boolean;
}

/** Shown when a SKU has no product row to take the name from */
const UNKNOWN_PRODUCT_NAME = 'Sản phẩm';

/** A SKU with what is needed to work out its stock: the stock row and the quantities held for orders. */
const SKU_WITH_STOCK = {
  product: { select: { id: true, name: true, thumbnail: true } },
  stock: true,
  reservations: {
    where: { status: ReservationStatus.RESERVED },
    select: { qty: true },
  },
} satisfies Prisma.SkuInclude;

type SkuWithStock = Prisma.SkuGetPayload<{ include: typeof SKU_WITH_STOCK }>;

/**
 * Every SKU with its stock row and the total held for orders, so a stock level can be filtered and
 * counted in the database. `available` is what can be sold now: on hand minus held, never below 0.
 */
const SKU_STOCK_LEVELS = Prisma.sql`
  FROM "Sku" s
  JOIN "Product" p ON p."id" = s."productId"
  LEFT JOIN "SkuStock" st ON st."skuId" = s."id"
  LEFT JOIN (
    SELECT "skuId", SUM("qty") AS "qty"
    FROM "Reservation"
    WHERE "status" = 'RESERVED'
    GROUP BY "skuId"
  ) r ON r."skuId" = s."id"`;
const AVAILABLE = Prisma.sql`GREATEST(0, COALESCE(st."onHand", 0) - COALESCE(r."qty", 0))`;

@Injectable()
export class AdminInventoryService {
  private readonly logger = new Logger(AdminInventoryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly locks: LockService,
    @Inject('IStockRepository') private readonly stockRepo: IStockRepository,
    @Inject('IAvailabilityStore')
    private readonly availabilityStore: IAvailabilityStore,
  ) {}

  async listInventory(
    query: AdminInventoryFilter,
  ): Promise<NumberedPage<AdminInventoryItem>> {
    // 1. Parse & chặn trần Deep Offset tự động
    const { page, limit, skip } = parseDefensivePagination(query);
    const matching = this.matching(query);

    const [ids, [{ total }]] = await Promise.all([
      this.prisma.$queryRaw<{ id: string }[]>`
        SELECT s."id" ${SKU_STOCK_LEVELS}
        WHERE ${matching}
        ORDER BY s."createdAt" DESC, s."id" DESC
        LIMIT ${limit} OFFSET ${skip}`,
      this.prisma.$queryRaw<{ total: number }[]>`
        SELECT count(*)::int AS "total" ${SKU_STOCK_LEVELS}
        WHERE ${matching}`,
    ]);

    const items = await this.readItems(ids.map((row) => row.id));

    // 2. Đóng gói trang kết quả kèm trần Capped Count tự động
    return toCappedNumberedPage(items, { page, limit, total });
  }

  async getInventoryStats(): Promise<AdminInventoryStats> {
    const [stats] = await this.prisma.$queryRaw<
      {
        totalSkus: number;
        totalStock: number;
        lowStockCount: number;
        outOfStockCount: number;
      }[]
    >`
      SELECT count(*)::int AS "totalSkus",
             COALESCE(sum(COALESCE(st."onHand", 0)), 0)::int AS "totalStock",
             count(*) FILTER (
               WHERE ${AVAILABLE} > 0 AND ${AVAILABLE} <= ${LOW_STOCK_THRESHOLD}
             )::int AS "lowStockCount",
             count(*) FILTER (WHERE ${AVAILABLE} = 0)::int AS "outOfStockCount"
      ${SKU_STOCK_LEVELS}`;

    return stats;
  }

  /**
   * Sets the stock on hand of a SKU, safely while customers are buying it:
   *
   *  1. One lock per SKU (the one a Redis rebuild takes too), so nothing rebuilds the Redis number
   *     from Postgres while the stock is being changed.
   *  2. In one Postgres transaction the stock row is locked, so a payment that takes units out of
   *     the warehouse, or another adjustment, waits instead of being overwritten. The new stock is
   *     refused if it is below the units held for orders.
   *  3. Before the transaction commits, the number in Redis is moved by the same difference in one
   *     atomic step that refuses to go below 0. That number already has every hold taken off,
   *     including orders being placed this very moment that Postgres has not seen yet, so this is
   *     what truly stops the stock from dropping below what is held. Throwing here undoes step 2.
   *
   * If Redis cannot be reached nothing is changed: stock that cannot be checked is not adjusted.
   */
  async adjustStock(
    skuId: string,
    dto: AdminStockAdjustment,
  ): Promise<AdminInventoryItem> {
    await this.locks.run(stockLockName(skuId), async () => {
      let redisMoved = false;
      try {
        await this.stockRepo.setOnHand(
          skuId,
          dto.totalStock,
          async (change) => {
            if (change.delta === 0) return;
            const result = await this.availabilityStore.adjust(
              skuId,
              change.delta,
            );
            if (result === 'WOULD_GO_NEGATIVE') {
              throw new InventoryDomainException(
                InventoryErrorCodes.INVALID_STOCK_ADJUSTMENT,
                `Total stock (${dto.totalStock}) cannot be less than the quantity held for orders, including orders being placed right now`,
              );
            }
            redisMoved = result === 'ADJUSTED';
          },
        );
      } catch (error) {
        // Redis was moved but Postgres did not keep the change: forget the number, so the next
        // read rebuilds it from what Postgres says
        if (redisMoved) await this.forgetAvailability(skuId);
        throw error;
      }
    });

    const [item] = await this.readItems([skuId]);
    return item;
  }

  /** At most CsvUtil.MAX_EXPORT_ROWS rows, newest first. */
  async exportInventoryCsv(
    query: Partial<AdminInventoryFilter> = {},
  ): Promise<string> {
    const ids = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT s."id" ${SKU_STOCK_LEVELS}
      WHERE ${this.matching(query)}
      ORDER BY s."createdAt" DESC, s."id" DESC
      LIMIT ${CsvUtil.MAX_EXPORT_ROWS}`;
    const items = await this.readItems(ids.map((row) => row.id));

    const header = [
      'Mã SKU',
      'Tên sản phẩm',
      'Tồn thực tế',
      'Đang giữ chỗ',
      'Khả dụng',
      'Đơn giá',
    ];

    const rows = items.map((it) => [
      it.skuCode,
      it.productName,
      it.totalStock,
      it.reserved,
      it.available,
      it.price,
    ]);

    return CsvUtil.buildCsv(header, rows);
  }

  /** The WHERE of the search box and of the LOW / OUT filter, shared by the list and the export. */
  private matching(query: {
    q?: string;
    status?: InventoryStockFilter;
  }): Prisma.Sql {
    const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`];

    const search = query.q?.trim();
    if (search) {
      const pattern = `%${StringUtil.escapeLike(search)}%`;
      conditions.push(
        Prisma.sql`(s."skuCode" ILIKE ${pattern} OR p."name" ILIKE ${pattern})`,
      );
    }

    if (query.status === InventoryStockFilter.OUT) {
      conditions.push(Prisma.sql`${AVAILABLE} = 0`);
    } else if (query.status === InventoryStockFilter.LOW) {
      conditions.push(
        Prisma.sql`${AVAILABLE} > 0 AND ${AVAILABLE} <= ${LOW_STOCK_THRESHOLD}`,
      );
    }

    return Prisma.join(conditions, ' AND ');
  }

  /** The items of these SKUs, in the order of `ids` (the order the database sorted them in). */
  private async readItems(ids: string[]): Promise<AdminInventoryItem[]> {
    if (ids.length === 0) return [];
    const skus = await this.prisma.sku.findMany({
      where: { id: { in: ids } },
      include: SKU_WITH_STOCK,
    });
    const byId = new Map(skus.map((sku) => [sku.id, this.toItem(sku)]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  private async forgetAvailability(skuId: string): Promise<void> {
    try {
      await this.availabilityStore.delete([skuId]);
    } catch (error) {
      this.logger.error(
        `SKU ${skuId}: the stock change was not kept but its Redis number could not be forgotten: ${(error as Error).message}`,
      );
    }
  }

  private toItem(sku: SkuWithStock): AdminInventoryItem {
    const totalStock = sku.stock?.onHand ?? 0;
    const reserved = sku.reservations.reduce((sum, r) => sum + r.qty, 0);

    return {
      id: sku.id,
      skuCode: sku.skuCode,
      productId: sku.productId,
      productName: sku.product?.name || UNKNOWN_PRODUCT_NAME,
      productThumbnail: sku.product?.thumbnail ?? null,
      totalStock,
      reserved,
      available: Math.max(0, totalStock - reserved),
      price: Number(sku.price),
    };
  }

  async getStockSnapshotsBySkuIds(
    skuIds: readonly string[],
  ): Promise<SkuStockSnapshot[]> {
    const uniqueIds = [...new Set(skuIds.filter(Boolean))];
    if (uniqueIds.length === 0) return [];

    const skus = await this.prisma.sku.findMany({
      where: { id: { in: uniqueIds } },
      select: {
        id: true,
        skuCode: true,
        stock: { select: { onHand: true } },
        reservations: {
          where: { status: ReservationStatus.RESERVED },
          select: { qty: true },
        },
      },
    });

    return skus.map((sku) => {
      const onHand = sku.stock?.onHand ?? 0;
      const reserved = sku.reservations.reduce((sum, r) => sum + r.qty, 0);
      const available = Math.max(0, onHand - reserved);
      return {
        skuId: sku.id,
        skuCode: sku.skuCode,
        onHand,
        reserved,
        available,
        isLowStock: available <= LOW_STOCK_THRESHOLD,
      };
    });
  }
}
