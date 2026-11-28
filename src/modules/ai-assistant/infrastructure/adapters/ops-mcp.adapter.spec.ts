import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AdminDashboardService } from '../../../dashboard/application/services/admin-dashboard.service.js';
import { AdminInventoryService } from '../../../inventory/application/services/admin-inventory.service.js';
import { AdminOrderService } from '../../../orders/application/services/admin-order.service.js';
import { OpsMcpAdapter } from './ops-mcp.adapter.js';

describe('OpsMcpAdapter', () => {
  let adminOrderService: {
    listOrders: ReturnType<typeof vi.fn>;
    getOrderDetail: ReturnType<typeof vi.fn>;
    getOrderCounts: ReturnType<typeof vi.fn>;
  };
  let adminInventoryService: {
    listInventory: ReturnType<typeof vi.fn>;
    getInventoryStats: ReturnType<typeof vi.fn>;
  };
  let adminDashboardService: {
    getKpis: ReturnType<typeof vi.fn>;
    getRevenueChart: ReturnType<typeof vi.fn>;
    getTopProducts: ReturnType<typeof vi.fn>;
  };
  let adapter: OpsMcpAdapter;

  beforeEach(() => {
    adminOrderService = {
      listOrders: vi.fn(),
      getOrderDetail: vi.fn(),
      getOrderCounts: vi.fn(),
    };
    adminInventoryService = {
      listInventory: vi.fn(),
      getInventoryStats: vi.fn(),
    };
    adminDashboardService = {
      getKpis: vi.fn(),
      getRevenueChart: vi.fn(),
      getTopProducts: vi.fn(),
    };
    adapter = new OpsMcpAdapter(
      adminOrderService as unknown as AdminOrderService,
      adminInventoryService as unknown as AdminInventoryService,
      adminDashboardService as unknown as AdminDashboardService,
    );
  });

  it('delegates order, inventory, and analytics calls to the respective exported domain services', async () => {
    adminOrderService.getOrderCounts.mockResolvedValue({ PENDING: 4 });
    adminInventoryService.getInventoryStats.mockResolvedValue({
      lowStockCount: 3,
    });
    adminDashboardService.getKpis.mockResolvedValue({ revenue: 990000 });

    expect(await adapter.getOrderCounts()).toEqual({ PENDING: 4 });
    expect(await adapter.getInventoryStats()).toEqual({ lowStockCount: 3 });
    expect(await adapter.getDashboardKpis(30)).toEqual({ revenue: 990000 });
    expect(adminDashboardService.getKpis).toHaveBeenCalledWith(30);
  });

  it('delegates listOrders, getOrderDetail, listInventory, getRevenueChart, and getTopProducts', async () => {
    adminOrderService.listOrders.mockResolvedValue({ data: [] });
    adminOrderService.getOrderDetail.mockResolvedValue({ id: 'o1' });
    adminInventoryService.listInventory.mockResolvedValue({ data: [] });
    adminDashboardService.getRevenueChart.mockResolvedValue({ series: [] });
    adminDashboardService.getTopProducts.mockResolvedValue([]);

    await adapter.listOrders({ page: 2, limit: 10, q: 'abc' });
    expect(adminOrderService.listOrders).toHaveBeenCalledWith({
      page: 2,
      limit: 10,
      status: undefined,
      paymentMethod: undefined,
      q: 'abc',
    });

    expect(await adapter.getOrderDetail('o1')).toEqual({ id: 'o1' });
    await adapter.listInventory({ page: 1, limit: 5 });
    expect(adminInventoryService.listInventory).toHaveBeenCalledWith({
      page: 1,
      limit: 5,
      status: undefined,
      q: undefined,
    });
    await adapter.getRevenueChart(14);
    expect(adminDashboardService.getRevenueChart).toHaveBeenCalledWith(14);
    await adapter.getTopProducts(3);
    expect(adminDashboardService.getTopProducts).toHaveBeenCalledWith(3);
  });
});
