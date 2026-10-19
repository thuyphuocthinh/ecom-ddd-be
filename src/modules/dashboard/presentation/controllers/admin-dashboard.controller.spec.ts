import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AdminDashboardController } from './admin-dashboard.controller.js';
import { AdminDashboardService } from '../../application/services/admin-dashboard.service.js';

describe('AdminDashboardController', () => {
  let controller: AdminDashboardController;
  let adminDashboardService: {
    getKpis: ReturnType<typeof vi.fn>;
    getRevenueChart: ReturnType<typeof vi.fn>;
    getTopProducts: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    adminDashboardService = {
      getKpis: vi.fn(),
      getRevenueChart: vi.fn(),
      getTopProducts: vi.fn(),
    };

    controller = new AdminDashboardController(
      adminDashboardService as unknown as AdminDashboardService,
    );
  });

  describe('getKpis', () => {
    it('delegates to adminDashboardService.getKpis with rangeDays', async () => {
      const mockKpis = {
        revenue: {
          total: 1000000,
          trendPercent: 10,
          trendUp: true,
          comparisonNote: 'so với 7 ngày trước',
        },
        orders: { total: 10, pendingDispatch: 2 },
        products: { totalProducts: 5, totalSkus: 15, draftCount: 1 },
        users: { totalCustomers: 50, suspendedCount: 0 },
      };
      adminDashboardService.getKpis.mockResolvedValue(mockKpis);

      const res = await controller.getKpis({ rangeDays: 7 });

      expect(adminDashboardService.getKpis).toHaveBeenCalledWith(7);
      expect(res).toBe(mockKpis);
    });
  });

  describe('getRevenueChart', () => {
    it('delegates to adminDashboardService.getRevenueChart with rangeDays', async () => {
      const mockChart = [{ label: 'T2', current: 100, previous: 90 }];
      adminDashboardService.getRevenueChart.mockResolvedValue(mockChart);

      const res = await controller.getRevenueChart({ rangeDays: 7 });

      expect(adminDashboardService.getRevenueChart).toHaveBeenCalledWith(7);
      expect(res).toBe(mockChart);
    });
  });

  describe('getTopProducts', () => {
    it('delegates to adminDashboardService.getTopProducts with limit', async () => {
      const mockTop = [
        {
          id: 'sku_1',
          name: 'Item',
          category: 'Cat',
          soldCount: 10,
          revenue: 1000,
        },
      ];
      adminDashboardService.getTopProducts.mockResolvedValue(mockTop);

      const res = await controller.getTopProducts({ limit: 5 });

      expect(adminDashboardService.getTopProducts).toHaveBeenCalledWith(5);
      expect(res).toBe(mockTop);
    });
  });
});
