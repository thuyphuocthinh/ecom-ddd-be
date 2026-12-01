import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  PrismaService,
  LockService,
  InventoryErrorCodes,
} from '@/core/index.js';
import { AdminInventoryService } from './admin-inventory.service.js';
import { stockLockName } from './stock-lock.js';
import {
  InventoryDomainException,
  type IAvailabilityStore,
  type IStockRepository,
  type StockChange,
} from '../../domain/index.js';

/**
 * The orchestration and the mapping. What the SQL does (the LOW / OUT filter, the stats, the
 * search, the row lock) is checked against a real database in admin-inventory.integration-spec.ts.
 */
describe('AdminInventoryService', () => {
  let service: AdminInventoryService;
  let prisma: {
    $queryRaw: ReturnType<typeof vi.fn>;
    sku: { findMany: ReturnType<typeof vi.fn> };
  };
  let locks: { run: ReturnType<typeof vi.fn> };
  let stockRepo: { setOnHand: ReturnType<typeof vi.fn> };
  let availabilityStore: {
    adjust: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };

  const fakeSkuRow = {
    id: 'sku_1',
    skuCode: 'OXF-M',
    productId: 'prod_1',
    price: new Prisma.Decimal('350000.00'),
    product: { id: 'prod_1', name: 'Áo sơ mi Oxford' },
    stock: { skuId: 'sku_1', onHand: 35 },
    reservations: [{ qty: 5 }],
  };

  const change = (over: Partial<StockChange> = {}): StockChange => ({
    previousOnHand: 35,
    onHand: 40,
    reserved: 5,
    delta: 5,
    ...over,
  });

  /** setOnHand that lets the callback run, like the real one does before it commits. */
  const setOnHandRunning = (stockChange: StockChange) =>
    stockRepo.setOnHand.mockImplementation(
      async (
        _sku: string,
        _onHand: number,
        before?: (c: StockChange) => unknown,
      ) => {
        await before?.(stockChange);
        return stockChange;
      },
    );

  beforeEach(() => {
    prisma = {
      $queryRaw: vi.fn(),
      sku: { findMany: vi.fn().mockResolvedValue([fakeSkuRow]) },
    };
    locks = { run: vi.fn((_name: string, work: () => unknown) => work()) };
    stockRepo = { setOnHand: vi.fn() };
    availabilityStore = {
      adjust: vi.fn().mockResolvedValue('ADJUSTED'),
      delete: vi.fn().mockResolvedValue(undefined),
    };

    service = new AdminInventoryService(
      prisma as unknown as PrismaService,
      locks as unknown as LockService,
      stockRepo as unknown as IStockRepository,
      availabilityStore as unknown as IAvailabilityStore,
    );
  });

  describe('listInventory', () => {
    it('returns the page the database chose, with available stock and numerical prices', async () => {
      prisma.$queryRaw
        .mockResolvedValueOnce([{ id: 'sku_1' }])
        .mockResolvedValueOnce([{ total: 1 }]);

      const result = await service.listInventory({ page: 1, limit: 10 });

      expect(result.data).toHaveLength(1);
      const item = result.data[0];
      expect(item).toEqual({
        id: 'sku_1',
        skuCode: 'OXF-M',
        productId: 'prod_1',
        productName: 'Áo sơ mi Oxford',
        productThumbnail: null,
        totalStock: 35,
        reserved: 5,
        available: 30,
        price: 350000,
      });
      expect(result.meta).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasMore: false,
        totalCapped: false,
      });
    });

    it('keeps the order the database sorted the page in', async () => {
      prisma.$queryRaw
        .mockResolvedValueOnce([{ id: 'sku_b' }, { id: 'sku_a' }])
        .mockResolvedValueOnce([{ total: 2 }]);
      prisma.sku.findMany.mockResolvedValue([
        { ...fakeSkuRow, id: 'sku_a' },
        { ...fakeSkuRow, id: 'sku_b' },
      ]);

      const result = await service.listInventory({});

      expect(result.data.map((item) => item.id)).toEqual(['sku_b', 'sku_a']);
    });

    it('reads no SKU rows for an empty page', async () => {
      prisma.$queryRaw
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ total: 0 }]);

      const result = await service.listInventory({ page: 4, limit: 10 });

      expect(result.data).toEqual([]);
      expect(result.meta.totalPages).toBe(1);
      expect(prisma.sku.findMany).not.toHaveBeenCalled();
    });

    it('throws BadRequestException when page exceeds NUMBERED_MAX_PAGE (deep offset defense)', async () => {
      await expect(
        service.listInventory({ page: 101, limit: 10 }),
      ).rejects.toThrow();
    });

    it('caps total at 1000 and sets totalCapped to true when total count > 1000', async () => {
      prisma.$queryRaw
        .mockResolvedValueOnce([{ id: 'sku_1' }])
        .mockResolvedValueOnce([{ total: 3500 }]);

      const result = await service.listInventory({ page: 1, limit: 10 });
      expect(result.meta.total).toBe(1000);
      expect(result.meta.totalCapped).toBe(true);
      expect(result.meta.totalPages).toBe(100);
    });
  });

  describe('getInventoryStats', () => {
    it('returns the counts the database worked out', async () => {
      const stats = {
        totalSkus: 3,
        totalStock: 28,
        lowStockCount: 1,
        outOfStockCount: 1,
      };
      prisma.$queryRaw.mockResolvedValue([stats]);

      expect(await service.getInventoryStats()).toEqual(stats);
    });
  });

  describe('adjustStock', () => {
    it('works under the SKU lock, moves Redis by the difference, and returns the fresh item', async () => {
      setOnHandRunning(change());
      prisma.sku.findMany.mockResolvedValue([
        { ...fakeSkuRow, stock: { skuId: 'sku_1', onHand: 40 } },
      ]);

      const updated = await service.adjustStock('sku_1', { totalStock: 40 });

      expect(locks.run).toHaveBeenCalledWith(
        stockLockName('sku_1'),
        expect.any(Function),
      );
      expect(stockRepo.setOnHand).toHaveBeenCalledWith(
        'sku_1',
        40,
        expect.any(Function),
      );
      expect(availabilityStore.adjust).toHaveBeenCalledWith('sku_1', 5);
      expect(availabilityStore.delete).not.toHaveBeenCalled();
      expect(updated.totalStock).toBe(40);
      expect(updated.available).toBe(35);
    });

    it('does not touch Redis when the stock did not change', async () => {
      setOnHandRunning(change({ onHand: 35, delta: 0 }));

      await service.adjustStock('sku_1', { totalStock: 35 });

      expect(availabilityStore.adjust).not.toHaveBeenCalled();
    });

    it('refuses, and writes nothing, when Redis says the new stock is below what is held (orders being placed right now)', async () => {
      availabilityStore.adjust.mockResolvedValue('WOULD_GO_NEGATIVE');
      setOnHandRunning(change({ onHand: 6, delta: -29 }));

      await expect(
        service.adjustStock('sku_1', { totalStock: 6 }),
      ).rejects.toMatchObject({
        code: InventoryErrorCodes.INVALID_STOCK_ADJUSTMENT.code,
      });
      // Redis was not moved, so there is nothing to forget
      expect(availabilityStore.delete).not.toHaveBeenCalled();
    });

    it('accepts a SKU whose number Redis does not have: Postgres alone decided, the rebuild reads it later', async () => {
      availabilityStore.adjust.mockResolvedValue('ABSENT');
      setOnHandRunning(change());

      await expect(
        service.adjustStock('sku_1', { totalStock: 40 }),
      ).resolves.toBeDefined();
      expect(availabilityStore.delete).not.toHaveBeenCalled();
    });

    it('forgets the Redis number when Redis was moved but Postgres did not keep the change', async () => {
      stockRepo.setOnHand.mockImplementation(
        async (
          _sku: string,
          _onHand: number,
          before?: (c: StockChange) => unknown,
        ) => {
          await before?.(change());
          throw new Error('commit failed');
        },
      );

      await expect(
        service.adjustStock('sku_1', { totalStock: 40 }),
      ).rejects.toThrow('commit failed');
      expect(availabilityStore.delete).toHaveBeenCalledWith(['sku_1']);
    });

    it('changes nothing when Redis cannot be reached (the error goes up, the transaction is undone)', async () => {
      const unavailable = new InventoryDomainException(
        InventoryErrorCodes.STOCK_UNAVAILABLE,
      );
      availabilityStore.adjust.mockRejectedValue(unavailable);
      stockRepo.setOnHand.mockImplementation(
        async (
          _sku: string,
          _onHand: number,
          before?: (c: StockChange) => unknown,
        ) => {
          await before?.(change());
        },
      );

      await expect(
        service.adjustStock('sku_1', { totalStock: 40 }),
      ).rejects.toBe(unavailable);
      expect(availabilityStore.delete).not.toHaveBeenCalled();
    });

    it('passes on the repository errors: SKU not found, stock below the held units', async () => {
      stockRepo.setOnHand.mockRejectedValue(
        new InventoryDomainException(InventoryErrorCodes.SKU_NOT_FOUND),
      );

      await expect(
        service.adjustStock('sku_unknown', { totalStock: 20 }),
      ).rejects.toMatchObject({ code: InventoryErrorCodes.SKU_NOT_FOUND.code });
    });
  });

  describe('exportInventoryCsv', () => {
    it('generates CSV with UTF-8 BOM, headers, and formatted inventory items', async () => {
      prisma.$queryRaw.mockResolvedValue([{ id: 'sku_1' }]);

      const csv = await service.exportInventoryCsv({ q: 'OXF' });

      expect(csv.startsWith('﻿')).toBe(true);
      expect(csv).toContain('"Mã SKU","Tên sản phẩm","Tồn thực tế"');
      expect(csv).toContain('"OXF-M"');
      expect(csv).toContain('"Áo sơ mi Oxford"');
      expect(csv).toContain('"35"'); // totalStock
      expect(csv).toContain('"5"'); // reserved
      expect(csv).toContain('"30"'); // available
      expect(csv).toContain('"350000"'); // price
    });

    it('generates header only when no SKUs match', async () => {
      prisma.$queryRaw.mockResolvedValue([]);

      const csv = await service.exportInventoryCsv({});

      const lines = csv.slice(1).trim().split('\r\n');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain('"Mã SKU"');
    });

    it('turns a product name that looks like a formula into plain text', async () => {
      prisma.$queryRaw.mockResolvedValue([{ id: 'sku_1' }]);
      prisma.sku.findMany.mockResolvedValue([
        { ...fakeSkuRow, product: { id: 'prod_1', name: '=1+1' } },
      ]);

      expect(await service.exportInventoryCsv({})).toContain(`"'=1+1"`);
    });
  });

  describe('getStockSnapshotsBySkuIds', () => {
    it('deduplicates SKU IDs, computes available stock, and flags low stock thresholds', async () => {
      prisma.sku.findMany.mockResolvedValue([
        {
          id: 'sku_1',
          skuCode: 'OXF-M',
          stock: { onHand: 12 },
          reservations: [{ qty: 4 }, { qty: 1 }],
        },
        {
          id: 'sku_2',
          skuCode: 'OXF-L',
          stock: { onHand: 30 },
          reservations: [],
        },
      ]);

      const snapshots = await service.getStockSnapshotsBySkuIds([
        'sku_1',
        'sku_1',
        'sku_2',
      ]);

      expect(prisma.sku.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: { in: ['sku_1', 'sku_2'] } },
        }),
      );
      expect(snapshots).toEqual([
        {
          skuId: 'sku_1',
          skuCode: 'OXF-M',
          onHand: 12,
          reserved: 5,
          available: 7,
          isLowStock: true,
        },
        {
          skuId: 'sku_2',
          skuCode: 'OXF-L',
          onHand: 30,
          reserved: 0,
          available: 30,
          isLowStock: false,
        },
      ]);
    });

    it('returns empty array without hitting database when skuIds is empty', async () => {
      expect(await service.getStockSnapshotsBySkuIds([])).toEqual([]);
      expect(prisma.sku.findMany).not.toHaveBeenCalled();
    });
  });
});
