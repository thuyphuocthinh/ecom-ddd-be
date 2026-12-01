import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/core/index.js';
import { AdminDashboardService } from './admin-dashboard.service.js';

describe('AdminDashboardService', () => {
  let service: AdminDashboardService;
  let prisma: {
    order: {
      aggregate: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
    };
    product: {
      count: ReturnType<typeof vi.fn>;
    };
    sku: {
      count: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
    };
    user: {
      count: ReturnType<typeof vi.fn>;
    };
    orderItem: {
      groupBy: ReturnType<typeof vi.fn>;
    };
  };

  beforeEach(() => {
    prisma = {
      order: {
        aggregate: vi.fn(),
        count: vi.fn(),
        findMany: vi.fn(),
      },
      product: {
        count: vi.fn(),
      },
      sku: {
        count: vi.fn(),
        findMany: vi.fn(),
      },
      user: {
        count: vi.fn(),
      },
      orderItem: {
        groupBy: vi.fn(),
      },
    };

    service = new AdminDashboardService(prisma as unknown as PrismaService);
  });

  describe('getKpis', () => {
    it('calculates revenue, orders, products, and users KPIs with trend comparison', async () => {
      // Current revenue: 1,500,000; Prev revenue: 1,000,000 (trend +50%)
      prisma.order.aggregate
        .mockResolvedValueOnce({
          _sum: { total: new Prisma.Decimal('1500000.00') },
        })
        .mockResolvedValueOnce({
          _sum: { total: new Prisma.Decimal('1000000.00') },
        });

      prisma.order.count
        .mockResolvedValueOnce(35) // total current orders
        .mockResolvedValueOnce(5); // pending dispatch

      prisma.product.count
        .mockResolvedValueOnce(20) // total products
        .mockResolvedValueOnce(2); // draft count

      prisma.sku.count.mockResolvedValueOnce(60); // total skus

      prisma.user.count
        .mockResolvedValueOnce(120) // total customers
        .mockResolvedValueOnce(3); // suspended users

      const kpis = await service.getKpis(7);

      expect(kpis.revenue.total).toBe(1500000);
      expect(kpis.revenue.trendPercent).toBe(50);
      expect(kpis.revenue.trendUp).toBe(true);
      expect(kpis.revenue.comparisonNote).toBe('so với 7 ngày trước đó');

      expect(kpis.orders.total).toBe(35);
      expect(kpis.orders.pendingDispatch).toBe(5);

      expect(kpis.products.totalProducts).toBe(20);
      expect(kpis.products.totalSkus).toBe(60);
      expect(kpis.products.draftCount).toBe(2);

      expect(kpis.users.totalCustomers).toBe(120);
      expect(kpis.users.suspendedCount).toBe(3);
    });
  });

  describe('getRevenueChart', () => {
    it('returns daily data points comparing current and previous periods', async () => {
      prisma.order.findMany.mockResolvedValue([
        {
          total: new Prisma.Decimal('200000'),
          createdAt: new Date(),
        },
      ]);

      const chart = await service.getRevenueChart(7);

      expect(chart).toHaveLength(7);
      expect(chart[0]).toHaveProperty('label');
      expect(chart[0]).toHaveProperty('current');
      expect(chart[0]).toHaveProperty('previous');
      expect(typeof chart[0].current).toBe('number');
      expect(typeof chart[0].previous).toBe('number');
    });
  });

  describe('getRevenueChart buckets', () => {
    it('puts each order on its own day and sums orders of the same day', async () => {
      const today = new Date();
      const earlierToday = new Date(today.getTime() - 1000);
      // Same weekday one period (7 days) ago falls on the "previous" line of today's point
      const weekAgo = new Date(today.getTime() - 7 * 86_400_000);
      prisma.order.findMany.mockResolvedValue([
        { total: new Prisma.Decimal('100000'), createdAt: today },
        { total: new Prisma.Decimal('50000'), createdAt: earlierToday },
        { total: new Prisma.Decimal('30000'), createdAt: weekAgo },
      ]);

      const chart = await service.getRevenueChart(7);

      const last = chart[chart.length - 1];
      expect(last.current).toBeGreaterThanOrEqual(100000);
      expect(last.previous).toBe(30000);
      expect(chart.reduce((sum, p) => sum + p.previous, 0)).toBe(30000);
    });

    it('returns as many points as the range asks for, with no cap at 30', async () => {
      prisma.order.findMany.mockResolvedValue([]);

      const chart = await service.getRevenueChart(60);

      expect(chart).toHaveLength(60);
    });
  });

  describe('getTopProducts', () => {
    it('names the category "Không rõ" when the SKU no longer exists', async () => {
      prisma.orderItem.groupBy.mockResolvedValue([
        {
          skuId: 'sku_gone',
          productName: 'Áo cũ',
          _sum: { quantity: 1, lineTotal: new Prisma.Decimal('1000') },
        },
      ]);
      prisma.sku.findMany.mockResolvedValue([]);

      const top = await service.getTopProducts(5);

      expect(top[0].category).toBe('Không rõ');
    });

    it('returns top products mapped with categories, sold count, and revenue', async () => {
      prisma.orderItem.groupBy.mockResolvedValue([
        {
          skuId: 'sku_1',
          productName: 'Áo thun basic',
          _sum: {
            quantity: 50,
            lineTotal: new Prisma.Decimal('10000000'),
          },
        },
      ]);

      prisma.sku.findMany.mockResolvedValue([
        {
          id: 'sku_1',
          product: {
            category: { name: 'Áo Nam' },
          },
        },
      ]);

      const top = await service.getTopProducts(5);

      expect(top).toHaveLength(1);
      expect(top[0].id).toBe('sku_1');
      expect(top[0].name).toBe('Áo thun basic');
      expect(top[0].category).toBe('Áo Nam');
      expect(top[0].soldCount).toBe(50);
      expect(top[0].revenue).toBe(10000000);
      expect(typeof top[0].revenue).toBe('number');
    });

    it('returns empty array if no orders exist', async () => {
      prisma.orderItem.groupBy.mockResolvedValue([]);

      const top = await service.getTopProducts(5);

      expect(top).toEqual([]);
    });
  });

  describe('getSalesSummaryByRange', () => {
    it('computes revenue, AOV, and cancellation rate across the requested date range', async () => {
      const from = new Date('2026-11-01T00:00:00.000Z');
      const to = new Date('2026-11-30T23:59:59.000Z');
      prisma.order.count.mockResolvedValueOnce(10).mockResolvedValueOnce(2);
      prisma.order.aggregate.mockResolvedValue({
        _count: { id: 6 },
        _sum: { total: new Prisma.Decimal('3000000') },
      });

      const summary = await service.getSalesSummaryByRange(from, to);

      expect(summary).toEqual({
        fromDate: '2026-11-01T00:00:00.000Z',
        toDate: '2026-11-30T23:59:59.000Z',
        totalOrders: 10,
        revenueOrders: 6,
        cancelledOrders: 2,
        cancelRatePercent: 20,
        grossRevenue: 3000000,
        averageOrderValue: 500000,
      });
    });
  });
});
