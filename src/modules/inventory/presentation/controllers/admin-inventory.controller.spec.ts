import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Response } from 'express';
import { AdminInventoryController } from './admin-inventory.controller.js';
import { AdminInventoryService } from '../../application/services/admin-inventory.service.js';
import {
  AdminListInventoryQueryDto,
  InventoryStockFilter,
} from '../dtos/admin-inventory.dto.js';

describe('AdminInventoryController', () => {
  let controller: AdminInventoryController;
  let adminInventoryService: {
    listInventory: ReturnType<typeof vi.fn>;
    getInventoryStats: ReturnType<typeof vi.fn>;
    adjustStock: ReturnType<typeof vi.fn>;
    exportInventoryCsv: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    adminInventoryService = {
      listInventory: vi.fn(),
      getInventoryStats: vi.fn(),
      adjustStock: vi.fn(),
      exportInventoryCsv: vi.fn(),
    };

    controller = new AdminInventoryController(
      adminInventoryService as unknown as AdminInventoryService,
    );
  });

  describe('list', () => {
    it('delegates to adminInventoryService.listInventory with query', async () => {
      const mockResult = {
        data: [],
        meta: {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 1,
          hasMore: false,
          totalCapped: false,
        },
      };
      adminInventoryService.listInventory.mockResolvedValue(mockResult);

      const query: AdminListInventoryQueryDto = {
        page: 1,
        limit: 10,
        status: InventoryStockFilter.LOW,
      };
      const res = await controller.list(query);

      expect(adminInventoryService.listInventory).toHaveBeenCalledWith(query);
      expect(res).toBe(mockResult);
    });
  });

  describe('stats', () => {
    it('delegates to adminInventoryService.getInventoryStats', async () => {
      const mockStats = {
        totalSkus: 10,
        totalStock: 500,
        lowStockCount: 2,
        outOfStockCount: 1,
      };
      adminInventoryService.getInventoryStats.mockResolvedValue(mockStats);

      const res = await controller.stats();

      expect(adminInventoryService.getInventoryStats).toHaveBeenCalled();
      expect(res).toBe(mockStats);
    });
  });

  describe('exportCsv', () => {
    it('calls exportInventoryCsv and sends CSV with proper attachment headers', async () => {
      const mockCsv = '\uFEFF"Mã SKU"\r\n"OXF-M"';
      adminInventoryService.exportInventoryCsv.mockResolvedValue(mockCsv);

      const res = {
        setHeader: vi.fn(),
        send: vi.fn(),
      } as unknown as Response;

      const query: Partial<AdminListInventoryQueryDto> = { q: 'OXF' };
      await controller.exportCsv(query, res);

      expect(adminInventoryService.exportInventoryCsv).toHaveBeenCalledWith(
        query,
      );
      expect(res.setHeader).toHaveBeenCalledWith(
        'Content-Type',
        'text/csv; charset=utf-8',
      );
      expect(res.setHeader).toHaveBeenCalledWith(
        'Content-Disposition',
        'attachment; filename="inventory.csv"',
      );
      expect(res.send).toHaveBeenCalledWith(mockCsv);
    });
  });

  describe('adjust', () => {
    it('delegates to adminInventoryService.adjustStock with skuId and dto', async () => {
      const mockUpdated = { id: 'sku_1', totalStock: 40 };
      adminInventoryService.adjustStock.mockResolvedValue(mockUpdated);

      const body = { totalStock: 40 };
      const res = await controller.adjust('sku_1', body);

      expect(adminInventoryService.adjustStock).toHaveBeenCalledWith(
        'sku_1',
        body,
      );
      expect(res).toBe(mockUpdated);
    });
  });
});
