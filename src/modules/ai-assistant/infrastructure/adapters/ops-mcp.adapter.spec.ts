import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CoreErrorCodes } from '@/core/index.js';
import { AdminDashboardService } from '../../../dashboard/application/services/admin-dashboard.service.js';
import { AdminInventoryService } from '../../../inventory/application/services/admin-inventory.service.js';
import { AdminOrderService } from '../../../orders/application/services/admin-order.service.js';
import { OpsMcpAdapter } from './ops-mcp.adapter.js';

describe('OpsMcpAdapter', () => {
  let adminOrderService: {
    listOrders: ReturnType<typeof vi.fn>;
    getOrderDetail: ReturnType<typeof vi.fn>;
    getOrderCounts: ReturnType<typeof vi.fn>;
    listPendingOrderSkuDemands: ReturnType<typeof vi.fn>;
  };
  let adminInventoryService: {
    listInventory: ReturnType<typeof vi.fn>;
    getInventoryStats: ReturnType<typeof vi.fn>;
    getStockSnapshotsBySkuIds: ReturnType<typeof vi.fn>;
  };
  let adminDashboardService: {
    getKpis: ReturnType<typeof vi.fn>;
    getRevenueChart: ReturnType<typeof vi.fn>;
    getTopProducts: ReturnType<typeof vi.fn>;
    getSalesSummaryByRange: ReturnType<typeof vi.fn>;
  };
  let adapter: OpsMcpAdapter;

  beforeEach(() => {
    adminOrderService = {
      listOrders: vi.fn(),
      getOrderDetail: vi.fn(),
      getOrderCounts: vi.fn(),
      listPendingOrderSkuDemands: vi.fn(),
    };
    adminInventoryService = {
      listInventory: vi.fn(),
      getInventoryStats: vi.fn(),
      getStockSnapshotsBySkuIds: vi.fn(),
    };
    adminDashboardService = {
      getKpis: vi.fn(),
      getRevenueChart: vi.fn(),
      getTopProducts: vi.fn(),
      getSalesSummaryByRange: vi.fn(),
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

  it('cross-checks pending orders against SKU stock levels and returns at-risk SKUs sorted by available asc', async () => {
    adminOrderService.listPendingOrderSkuDemands.mockResolvedValue([
      {
        orderId: 'o1',
        orderStatus: 'PENDING',
        orderCreatedAt: new Date(),
        skuId: 'sku-low',
        productName: 'Áo thun M',
        quantity: 2,
      },
      {
        orderId: 'o2',
        orderStatus: 'CONFIRMED',
        orderCreatedAt: new Date(),
        skuId: 'sku-low',
        productName: 'Áo thun M',
        quantity: 3,
      },
      {
        orderId: 'o2',
        orderStatus: 'CONFIRMED',
        orderCreatedAt: new Date(),
        skuId: 'sku-ok',
        productName: 'Giày L',
        quantity: 1,
      },
    ]);
    adminInventoryService.getStockSnapshotsBySkuIds.mockResolvedValue([
      {
        skuId: 'sku-low',
        skuCode: 'TEE-M',
        onHand: 6,
        reserved: 4,
        available: 2,
        isLowStock: true,
      },
      {
        skuId: 'sku-ok',
        skuCode: 'SHOE-L',
        onHand: 50,
        reserved: 2,
        available: 48,
        isLowStock: false,
      },
    ]);

    const res = await adapter.getPendingOrdersStockRisk(20);
    expect(adminOrderService.listPendingOrderSkuDemands).toHaveBeenCalledWith(
      20,
    );
    expect(res).toEqual({
      checkedOrderItems: 3,
      atRiskSkus: [
        {
          skuId: 'sku-low',
          skuCode: 'TEE-M',
          productName: 'Áo thun M',
          available: 2,
          onHand: 6,
          reserved: 4,
          pendingQty: 5,
          isLowStock: true,
          affectedOrderIds: ['o1', 'o2'],
        },
      ],
    });
  });

  it('validates ISO dates on getSalesSummaryByRange and delegates valid range', async () => {
    expect(() =>
      adapter.getSalesSummaryByRange({
        fromDate: '2026-11-10T00:00:00Z',
        toDate: '2026-11-01T00:00:00Z',
      }),
    ).toThrowError(
      expect.objectContaining({ code: CoreErrorCodes.VALIDATION_ERROR.code }),
    );

    adminDashboardService.getSalesSummaryByRange.mockResolvedValue({
      grossRevenue: 1500000,
    });
    const res = await adapter.getSalesSummaryByRange({
      fromDate: '2026-11-01T00:00:00Z',
      toDate: '2026-11-10T23:59:59Z',
    });
    expect(res).toEqual({ grossRevenue: 1500000 });
    expect(adminDashboardService.getSalesSummaryByRange).toHaveBeenCalledWith(
      new Date('2026-11-01T00:00:00Z'),
      new Date('2026-11-10T23:59:59Z'),
    );
  });

  it('delegates cancelOrder to CommandBus with AdminCancelOrderCommand', async () => {
    const commandBus = { execute: vi.fn().mockResolvedValue(undefined) };
    const writableAdapter = new OpsMcpAdapter(
      adminOrderService as unknown as AdminOrderService,
      adminInventoryService as unknown as AdminInventoryService,
      adminDashboardService as unknown as AdminDashboardService,
      commandBus as never,
    );

    const res = await writableAdapter.cancelOrder('ord-1', 'Hết hàng');
    expect(res).toEqual({ cancelled: true, orderId: 'ord-1' });
    expect(commandBus.execute).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'ord-1', reason: 'Hết hàng' }),
    );
  });
});
