import { Injectable } from '@nestjs/common';
import {
  OrderStatus,
  ProductStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { PrismaService, TimeUtil } from '@/core/index.js';
import type {
  AdminDashboardKpis,
  ChartDataPoint,
  TopProduct,
} from '../admin-dashboard.types.js';

// Only these orders have brought money in; cancelled, expired and unpaid ones have not
const REVENUE_STATUSES: OrderStatus[] = [
  OrderStatus.CONFIRMED,
  OrderStatus.SHIPPING,
  OrderStatus.DELIVERED,
];

/** Shown when the SKU of a sold item no longer exists, so its category cannot be looked up */
const UNKNOWN_CATEGORY = 'Không rõ';

export interface AdminSalesRangeSummary {
  fromDate: string;
  toDate: string;
  totalOrders: number;
  revenueOrders: number;
  cancelledOrders: number;
  cancelRatePercent: number;
  grossRevenue: number;
  averageOrderValue: number;
}

const WEEKDAY_LABELS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

@Injectable()
export class AdminDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getKpis(rangeDays: number = 7): Promise<AdminDashboardKpis> {
    const days = Math.max(1, rangeDays);
    const now = new Date();
    const currentStart = TimeUtil.startOfDay(TimeUtil.subDays(days - 1, now));
    const prevStart = TimeUtil.startOfDay(TimeUtil.subDays(2 * days - 1, now));

    const [
      currentRevenueAgg,
      prevRevenueAgg,
      currentOrdersCount,
      pendingDispatchCount,
      totalProducts,
      totalSkus,
      draftProducts,
      totalCustomers,
      suspendedUsers,
    ] = await Promise.all([
      this.prisma.order.aggregate({
        where: {
          status: { in: REVENUE_STATUSES },
          createdAt: { gte: currentStart, lte: now },
        },
        _sum: { total: true },
      }),
      this.prisma.order.aggregate({
        where: {
          status: { in: REVENUE_STATUSES },
          createdAt: { gte: prevStart, lt: currentStart },
        },
        _sum: { total: true },
      }),
      this.prisma.order.count({
        where: { createdAt: { gte: currentStart, lte: now } },
      }),
      this.prisma.order.count({
        where: { status: OrderStatus.CONFIRMED },
      }),
      this.prisma.product.count(),
      this.prisma.sku.count(),
      this.prisma.product.count({
        where: { status: ProductStatus.DRAFT },
      }),
      this.prisma.user.count({
        where: { role: UserRole.CUSTOMER },
      }),
      this.prisma.user.count({
        where: { status: UserStatus.SUSPENDED },
      }),
    ]);

    const totalRev = Number(currentRevenueAgg._sum.total || 0);
    const prevRev = Number(prevRevenueAgg._sum.total || 0);

    let trendPercent = 0;
    if (prevRev > 0) {
      trendPercent = Math.round(((totalRev - prevRev) / prevRev) * 1000) / 10;
    } else if (totalRev > 0) {
      trendPercent = 100;
    }

    const trendUp = totalRev >= prevRev;

    return {
      revenue: {
        total: totalRev,
        trendPercent: Math.abs(trendPercent),
        trendUp,
        comparisonNote: `so với ${days} ngày trước đó`,
      },
      orders: {
        total: currentOrdersCount,
        pendingDispatch: pendingDispatchCount,
      },
      products: {
        totalProducts,
        totalSkus,
        draftCount: draftProducts,
      },
      users: {
        totalCustomers,
        suspendedCount: suspendedUsers,
      },
    };
  }

  async getRevenueChart(rangeDays: number = 7): Promise<ChartDataPoint[]> {
    const days = Math.max(1, rangeDays);
    const now = new Date();

    const prevStart = TimeUtil.startOfDay(TimeUtil.subDays(2 * days - 1, now));

    const orders = await this.prisma.order.findMany({
      where: {
        status: { in: REVENUE_STATUSES },
        createdAt: { gte: prevStart, lte: now },
      },
      select: {
        total: true,
        createdAt: true,
      },
    });

    // Revenue per calendar day, keyed by the start of that day: each order is read once
    const revenueByDay = new Map<number, number>();
    for (const order of orders) {
      const dayKey = TimeUtil.startOfDay(order.createdAt).getTime();
      revenueByDay.set(
        dayKey,
        (revenueByDay.get(dayKey) ?? 0) + Number(order.total),
      );
    }
    const revenueOn = (day: Date): number =>
      Math.round(revenueByDay.get(day.getTime()) ?? 0);

    const chartPoints: ChartDataPoint[] = [];
    for (let i = 0; i < days; i++) {
      const currentDay = TimeUtil.startOfDay(
        TimeUtil.subDays(days - 1 - i, now),
      );
      const previousDay = TimeUtil.startOfDay(
        TimeUtil.subDays(2 * days - 1 - i, now),
      );

      chartPoints.push({
        label: this.dayLabel(currentDay, days),
        current: revenueOn(currentDay),
        previous: revenueOn(previousDay),
      });
    }

    return chartPoints;
  }

  async getTopProducts(limit: number = 5): Promise<TopProduct[]> {
    const safeLimit = Math.min(50, Math.max(1, limit));

    const grouped = await this.prisma.orderItem.groupBy({
      by: ['skuId', 'productName'],
      where: {
        order: { status: { in: REVENUE_STATUSES } },
      },
      _sum: {
        quantity: true,
        lineTotal: true,
      },
      orderBy: {
        _sum: {
          lineTotal: 'desc',
        },
      },
      take: safeLimit,
    });

    if (grouped.length === 0) {
      return [];
    }

    const skuIds = grouped.map((g) => g.skuId);
    const skus = await this.prisma.sku.findMany({
      where: { id: { in: skuIds } },
      select: {
        id: true,
        product: {
          select: {
            category: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    });

    const categoryMap = new Map<string, string>();
    for (const sku of skus) {
      if (sku.product?.category?.name) {
        categoryMap.set(sku.id, sku.product.category.name);
      }
    }

    return grouped.map((item) => ({
      id: item.skuId,
      name: item.productName,
      category: categoryMap.get(item.skuId) || UNKNOWN_CATEGORY,
      soldCount: item._sum.quantity ?? 0,
      revenue: Number(item._sum.lineTotal ?? 0),
    }));
  }

  /** A week is labelled by weekday ("T2"); any other length by date ("19/10") */
  private dayLabel(day: Date, rangeDays: number): string {
    if (rangeDays === 7) return WEEKDAY_LABELS[day.getDay()];
    return `${day.getDate()}/${day.getMonth() + 1}`;
  }

  async getSalesSummaryByRange(
    fromDate: Date,
    toDate: Date,
  ): Promise<AdminSalesRangeSummary> {
    const range = { gte: fromDate, lte: toDate };
    const [totalOrders, cancelledOrders, revenueAgg] = await Promise.all([
      this.prisma.order.count({ where: { createdAt: range } }),
      this.prisma.order.count({
        where: { createdAt: range, status: OrderStatus.CANCELLED },
      }),
      this.prisma.order.aggregate({
        where: { createdAt: range, status: { in: REVENUE_STATUSES } },
        _count: { id: true },
        _sum: { total: true },
      }),
    ]);

    const revenueOrders = revenueAgg._count.id;
    const grossRevenue = Number(revenueAgg._sum.total ?? 0);
    const averageOrderValue =
      revenueOrders > 0 ? Math.round(grossRevenue / revenueOrders) : 0;
    const cancelRatePercent =
      totalOrders > 0
        ? Number(((cancelledOrders / totalOrders) * 100).toFixed(2))
        : 0;

    return {
      fromDate: fromDate.toISOString(),
      toDate: toDate.toISOString(),
      totalOrders,
      revenueOrders,
      cancelledOrders,
      cancelRatePercent,
      grossRevenue,
      averageOrderValue,
    };
  }
}
