import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Prisma } from '@prisma/client';
import { PrismaService, InventoryErrorCodes } from '@/core/index.js';
import { AdminInventoryService } from './admin-inventory.service.js';
import { InventoryStockFilter } from '../../presentation/dtos/admin-inventory.dto.js';
import {
  InventoryDomainException,
  type IAvailabilityStore,
} from '../../domain/index.js';

describe('AdminInventoryService', () => {
  let service: AdminInventoryService;
  let prisma: {
    sku: {
      findMany: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
    };
    skuStock: {
      upsert: ReturnType<typeof vi.fn>;
    };
  };
  let availabilityStore: {
    delete: ReturnType<typeof vi.fn>;
  };

  const fakeSkuRow = {
    id: 'sku_1',
    skuCode: 'OXF-M',
    productId: 'prod_1',
    price: new Prisma.Decimal('350000.00'),
    product: {
      id: 'prod_1',
      name: 'Áo sơ mi Oxford',
    },
    stock: {
      skuId: 'sku_1',
      onHand: 35,
    },
    reservations: [{ qty: 5 }],
  };

  beforeEach(() => {
    prisma = {
      sku: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        count: vi.fn(),
      },
      skuStock: {
        upsert: vi.fn(),
      },
    };
    availabilityStore = {
      delete: vi.fn(),
    };

    service = new AdminInventoryService(
      prisma as unknown as PrismaService,
      availabilityStore as unknown as IAvailabilityStore,
    );
  });

  describe('listInventory', () => {
    it('returns numbered paginated inventory with available stock and numerical prices', async () => {
      prisma.sku.findMany.mockResolvedValue([fakeSkuRow]);
      prisma.sku.count.mockResolvedValue(1);

      const result = await service.listInventory({ page: 1, limit: 10 });

      expect(result.data).toHaveLength(1);
      const item = result.data[0];
      expect(item.id).toBe('sku_1');
      expect(item.skuCode).toBe('OXF-M');
      expect(item.productName).toBe('Áo sơ mi Oxford');
      expect(item.totalStock).toBe(35);
      expect(item.reserved).toBe(5);
      expect(item.available).toBe(30);
      expect(item.price).toBe(350000);
      expect(typeof item.price).toBe('number');

      expect(result.meta).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasMore: false,
        totalCapped: false,
      });
    });

    it('filters properly by LOW and OUT status', async () => {
      const lowStockSku = {
        ...fakeSkuRow,
        id: 'sku_low',
        stock: { onHand: 8 },
        reservations: [{ qty: 2 }], // available = 6 (LOW)
      };
      const outOfStockSku = {
        ...fakeSkuRow,
        id: 'sku_out',
        stock: { onHand: 2 },
        reservations: [{ qty: 2 }], // available = 0 (OUT)
      };
      const normalSku = {
        ...fakeSkuRow,
        id: 'sku_normal',
        stock: { onHand: 50 },
        reservations: [], // available = 50
      };

      prisma.sku.findMany.mockResolvedValue([
        lowStockSku,
        outOfStockSku,
        normalSku,
      ]);

      const lowResult = await service.listInventory({
        page: 1,
        limit: 10,
        status: InventoryStockFilter.LOW,
      });
      expect(lowResult.data).toHaveLength(1);
      expect(lowResult.data[0].id).toBe('sku_low');

      const outResult = await service.listInventory({
        page: 1,
        limit: 10,
        status: InventoryStockFilter.OUT,
      });
      expect(outResult.data).toHaveLength(1);
      expect(outResult.data[0].id).toBe('sku_out');
    });
  });

  describe('getInventoryStats', () => {
    it('aggregates totalSkus, totalStock, lowStockCount, and outOfStockCount', async () => {
      prisma.sku.findMany.mockResolvedValue([
        {
          id: 'sku_1',
          stock: { onHand: 20 },
          reservations: [], // available = 20
        },
        {
          id: 'sku_2',
          stock: { onHand: 5 },
          reservations: [], // available = 5 (LOW)
        },
        {
          id: 'sku_3',
          stock: { onHand: 3 },
          reservations: [{ qty: 3 }], // available = 0 (OUT)
        },
      ]);

      const stats = await service.getInventoryStats();

      expect(stats.totalSkus).toBe(3);
      expect(stats.totalStock).toBe(28); // 20 + 5 + 3
      expect(stats.lowStockCount).toBe(1);
      expect(stats.outOfStockCount).toBe(1);
    });
  });

  describe('adjustStock', () => {
    it('updates stock and invalidates Redis availability store when valid', async () => {
      prisma.sku.findUnique.mockResolvedValue(fakeSkuRow);
      prisma.skuStock.upsert.mockResolvedValue({
        skuId: 'sku_1',
        onHand: 40,
      });

      const updated = await service.adjustStock('sku_1', { totalStock: 40 });

      expect(prisma.skuStock.upsert).toHaveBeenCalledWith({
        where: { skuId: 'sku_1' },
        update: { onHand: 40 },
        create: { skuId: 'sku_1', onHand: 40 },
      });
      expect(availabilityStore.delete).toHaveBeenCalledWith(['sku_1']);
      expect(updated.totalStock).toBe(40);
      expect(updated.available).toBe(35); // 40 - 5
    });

    it('throws InventoryDomainException when totalStock is less than current reserved', async () => {
      prisma.sku.findUnique.mockResolvedValue(fakeSkuRow); // reserved = 5

      await expect(
        service.adjustStock('sku_1', { totalStock: 4 }),
      ).rejects.toMatchObject({
        code: InventoryErrorCodes.INVALID_STOCK_ADJUSTMENT.code,
      });
    });

    it('throws InventoryDomainException when SKU does not exist', async () => {
      prisma.sku.findUnique.mockResolvedValue(null);

      await expect(
        service.adjustStock('sku_unknown', { totalStock: 20 }),
      ).rejects.toMatchObject({
        code: InventoryErrorCodes.SKU_NOT_FOUND.code,
      });
    });
  });

  describe('exportInventoryCsv', () => {
    it('generates CSV with UTF-8 BOM, headers, and formatted inventory items', async () => {
      prisma.sku.findMany.mockResolvedValue([fakeSkuRow]);

      const csv = await service.exportInventoryCsv({ q: 'OXF' });

      expect(prisma.sku.findMany).toHaveBeenCalled();
      expect(csv.startsWith('\uFEFF')).toBe(true);
      expect(csv).toContain('"Mã SKU","Tên sản phẩm","Tồn thực tế"');
      expect(csv).toContain('"OXF-M"');
      expect(csv).toContain('"Áo sơ mi Oxford"');
      expect(csv).toContain('"35"'); // totalStock
      expect(csv).toContain('"5"'); // reserved
      expect(csv).toContain('"30"'); // available
      expect(csv).toContain('"350000"'); // price
    });

    it('filters out items based on status: OUT', async () => {
      prisma.sku.findMany.mockResolvedValue([fakeSkuRow]); // available = 30 > 0

      const csv = await service.exportInventoryCsv({
        status: InventoryStockFilter.OUT,
      });

      expect(csv.startsWith('\uFEFF')).toBe(true);
      const lines = csv.slice(1).trim().split('\r\n');
      expect(lines).toHaveLength(1); // header only
    });

    it('generates header only when no SKUs match', async () => {
      prisma.sku.findMany.mockResolvedValue([]);

      const csv = await service.exportInventoryCsv({});

      expect(csv.startsWith('\uFEFF')).toBe(true);
      const lines = csv.slice(1).trim().split('\r\n');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain('"Mã SKU"');
    });
  });
});
