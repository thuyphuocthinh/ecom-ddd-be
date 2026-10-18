import { Injectable } from '@nestjs/common';
import {
  OrderStatus,
  ProductStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { PrismaService, TimeUtil } from '@/core/index.js';
import {
  AdminDashboardKpisResponseDto,
  ChartDataPointDto,
  TopProductDto,
} from '../../presentation/dtos/admin-dashboard.dto.js';

@Injectable()
export class AdminDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getKpis(rangeDays: number = 7): Promise<AdminDashboardKpisResponseDto> {
    const days = Math.max(1, rangeDays);
    const now = new Date();
    const currentStart = TimeUtil.startOfDay(TimeUtil.subDays(days - 1, now));
    const prevStart = TimeUtil.startOfDay(TimeUtil.subDays(2 * days - 1, now));

    const validStatuses: OrderStatus[] = [
      OrderStatus.CONFIRMED,
      OrderStatus.SHIPPING,
      OrderStatus.DELIVERED,
    ];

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
          status: { in: validStatuses },
          createdAt: { gte: currentStart, lte: now },
        },
        _sum: { total: true },
      }),
      this.prisma.order.aggregate({
        where: {
          status: { in: validStatuses },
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

  async getRevenueChart(rangeDays: number = 7): Promise<ChartDataPointDto[]> {
    const days = Math.min(30, Math.max(1, rangeDays));
    const now = new Date();

    const currentStart = TimeUtil.startOfDay(TimeUtil.subDays(days - 1, now));
    const prevStart = TimeUtil.startOfDay(TimeUtil.subDays(2 * days - 1, now));

    const validStatuses: OrderStatus[] = [
      OrderStatus.CONFIRMED,
      OrderStatus.SHIPPING,
      OrderStatus.DELIVERED,
    ];

    const orders = await this.prisma.order.findMany({
      where: {
        status: { in: validStatuses },
        createdAt: { gte: prevStart, lte: now },
      },
      select: {
        total: true,
        createdAt: true,
      },
    });

    const dayLabels = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const chartPoints: ChartDataPointDto[] = [];

    for (let i = 0; i < days; i++) {
      const currentDayStart = TimeUtil.startOfDay(
        TimeUtil.subDays(days - 1 - i, now),
      );
      const currentDayEnd = TimeUtil.endOfDay(currentDayStart);

      const prevDayStart = TimeUtil.startOfDay(
        TimeUtil.subDays(2 * days - 1 - i, now),
      );
      const prevDayEnd = TimeUtil.endOfDay(prevDayStart);

      let currentSum = 0;
      let prevSum = 0;

      for (const order of orders) {
        const time = order.createdAt.getTime();
        const amount = Number(order.total);
        if (
          time >= currentDayStart.getTime() &&
          time <= currentDayEnd.getTime()
        ) {
          currentSum += amount;
        } else if (
          time >= prevDayStart.getTime() &&
          time <= prevDayEnd.getTime()
        ) {
          prevSum += amount;
        }
      }

      let label: string;
      if (days === 7) {
        label = dayLabels[currentDayStart.getDay()] || `N${i + 1}`;
      } else {
        const d = currentDayStart.getDate();
        const m = currentDayStart.getMonth() + 1;
        label = `${d}/${m}`;
      }

      chartPoints.push({
        label,
        current: Math.round(currentSum),
        previous: Math.round(prevSum),
      });
    }

    return chartPoints;
  }

  async getTopProducts(limit: number = 5): Promise<TopProductDto[]> {
    const safeLimit = Math.min(50, Math.max(1, limit));

    const grouped = await this.prisma.orderItem.groupBy({
      by: ['skuId', 'productName'],
      where: {
        order: {
          status: {
            in: [
              OrderStatus.CONFIRMED,
              OrderStatus.SHIPPING,
              OrderStatus.DELIVERED,
            ],
          },
        },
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
      category: categoryMap.get(item.skuId) || 'Thời trang',
      soldCount: item._sum.quantity ?? 0,
      revenue: Number(item._sum.lineTotal ?? 0),
    }));
  }
}
