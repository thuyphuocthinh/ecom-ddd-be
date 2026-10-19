import { Injectable } from '@nestjs/common';
import { InventoryErrorCodes, PrismaService } from '@/core/index.js';
import {
  InventoryDomainException,
  type IStockRepository,
  type StockChange,
  type StockSnapshot,
} from '../../domain/index.js';

@Injectable()
export class PrismaStockRepository implements IStockRepository {
  constructor(private readonly prisma: PrismaService) {}

  async getSnapshot(skuId: string): Promise<StockSnapshot | null> {
    // One statement, so `onHand` and the held total come from the same consistent view of the data
    const rows = await this.prisma.$queryRaw<
      { onHand: number; reserved: bigint | number }[]
    >`
      SELECT s."onHand" AS "onHand",
             COALESCE((
               SELECT SUM(r."qty") FROM "Reservation" r
               WHERE r."skuId" = s."skuId" AND r."status" = 'RESERVED'
             ), 0) AS "reserved"
      FROM "SkuStock" s
      WHERE s."skuId" = ${skuId}`;
    if (rows.length === 0) return null;
    // SUM of an integer column is a bigint in Postgres
    return {
      onHand: Number(rows[0].onHand),
      reserved: Number(rows[0].reserved),
    };
  }

  async setOnHand(
    skuId: string,
    onHand: number,
    beforeCommit?: (change: StockChange) => Promise<void>,
  ): Promise<StockChange> {
    return this.prisma.$transaction(async (tx) => {
      const sku = await tx.sku.findUnique({
        where: { id: skuId },
        select: { id: true },
      });
      if (!sku) {
        throw new InventoryDomainException(
          InventoryErrorCodes.SKU_NOT_FOUND,
          `SKU ${skuId} not found`,
        );
      }

      // A SKU that never had stock gets its row now (a second request creating it at the same
      // moment is skipped, not an error), then the row is locked until this transaction ends
      await tx.skuStock.createMany({
        data: [{ skuId, onHand: 0 }],
        skipDuplicates: true,
      });
      const [locked] = await tx.$queryRaw<
        { onHand: number; reserved: bigint | number }[]
      >`
        SELECT s."onHand" AS "onHand",
               COALESCE((
                 SELECT SUM(r."qty") FROM "Reservation" r
                 WHERE r."skuId" = s."skuId" AND r."status" = 'RESERVED'
               ), 0) AS "reserved"
        FROM "SkuStock" s
        WHERE s."skuId" = ${skuId}
        FOR UPDATE OF s`;

      const previousOnHand = Number(locked.onHand);
      const reserved = Number(locked.reserved);
      if (onHand < reserved) {
        throw new InventoryDomainException(
          InventoryErrorCodes.INVALID_STOCK_ADJUSTMENT,
          `Total stock (${onHand}) cannot be less than currently reserved quantity (${reserved})`,
        );
      }

      const change: StockChange = {
        previousOnHand,
        onHand,
        reserved,
        delta: onHand - previousOnHand,
      };
      await beforeCommit?.(change);

      await tx.skuStock.update({ where: { skuId }, data: { onHand } });
      return change;
    });
  }
}
