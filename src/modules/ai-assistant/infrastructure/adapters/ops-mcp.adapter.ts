import { Injectable, Optional } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { CoreErrorCodes } from '@/core/index.js';
import { AdminDashboardService } from '../../../dashboard/application/services/admin-dashboard.service.js';
import type { InventoryStockFilter } from '../../../inventory/application/admin-inventory.types.js';
import { AdminInventoryService } from '../../../inventory/application/services/admin-inventory.service.js';
import { AdminCancelOrderCommand } from '../../../orders/application/index.js';
import { AdminOrderService } from '../../../orders/application/services/admin-order.service.js';
import type {
  OrderStatus,
  PaymentMethod,
} from '../../../orders/domain/index.js';
import type {
  IOpsToolPort,
  OpsPendingOrderStockRiskItem,
  OpsPendingOrderStockRiskResult,
} from '../../application/ports/ops-tool.port.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';

@Injectable()
export class OpsMcpAdapter implements IOpsToolPort {
  constructor(
    private readonly adminOrderService: AdminOrderService,
    private readonly adminInventoryService: AdminInventoryService,
    private readonly adminDashboardService: AdminDashboardService,
    @Optional()
    private readonly commandBus?: CommandBus,
  ) {}

  listOrders(params: {
    page: number;
    limit: number;
    status?: string;
    paymentMethod?: string;
    q?: string;
  }): Promise<unknown> {
    return this.adminOrderService.listOrders({
      page: params.page,
      limit: params.limit,
      status: params.status as OrderStatus | undefined,
      paymentMethod: params.paymentMethod as PaymentMethod | undefined,
      q: params.q,
    });
  }

  getOrderDetail(orderId: string): Promise<unknown> {
    return this.adminOrderService.getOrderDetail(orderId);
  }

  getOrderCounts(): Promise<Record<string, number>> {
    return this.adminOrderService.getOrderCounts();
  }

  listInventory(params: {
    page: number;
    limit: number;
    status?: string;
    q?: string;
  }): Promise<unknown> {
    return this.adminInventoryService.listInventory({
      page: params.page,
      limit: params.limit,
      status: params.status as InventoryStockFilter | undefined,
      q: params.q,
    });
  }

  getInventoryStats(): Promise<unknown> {
    return this.adminInventoryService.getInventoryStats();
  }

  getDashboardKpis(rangeDays: number): Promise<unknown> {
    return this.adminDashboardService.getKpis(rangeDays);
  }

  getRevenueChart(rangeDays: number): Promise<unknown> {
    return this.adminDashboardService.getRevenueChart(rangeDays);
  }

  getTopProducts(limit: number): Promise<unknown> {
    return this.adminDashboardService.getTopProducts(limit);
  }

  async getPendingOrdersStockRisk(
    limit: number = 30,
  ): Promise<OpsPendingOrderStockRiskResult> {
    const demands =
      await this.adminOrderService.listPendingOrderSkuDemands(limit);
    const snapshots =
      await this.adminInventoryService.getStockSnapshotsBySkuIds(
        demands.map((d) => d.skuId),
      );
    const stockBySku = new Map(snapshots.map((s) => [s.skuId, s]));

    const grouped = new Map<string, OpsPendingOrderStockRiskItem>();
    for (const row of demands) {
      const snap = stockBySku.get(row.skuId);
      const current = grouped.get(row.skuId) ?? {
        skuId: row.skuId,
        skuCode: snap?.skuCode ?? row.skuId,
        productName: row.productName,
        available: snap?.available ?? 0,
        onHand: snap?.onHand ?? 0,
        reserved: snap?.reserved ?? 0,
        pendingQty: 0,
        isLowStock: snap?.isLowStock ?? true,
        affectedOrderIds: [],
      };
      current.pendingQty += row.quantity;
      if (!current.affectedOrderIds.includes(row.orderId)) {
        current.affectedOrderIds.push(row.orderId);
      }
      grouped.set(row.skuId, current);
    }

    const atRiskSkus = [...grouped.values()]
      .filter((item) => item.isLowStock || item.available < item.pendingQty)
      .sort((a, b) => a.available - b.available);

    return { checkedOrderItems: demands.length, atRiskSkus };
  }

  getSalesSummaryByRange(params: {
    fromDate: string;
    toDate: string;
  }): Promise<unknown> {
    const from = new Date(params.fromDate);
    const to = new Date(params.toDate);
    if (
      Number.isNaN(from.getTime()) ||
      Number.isNaN(to.getTime()) ||
      from > to
    ) {
      throw new AiAssistantDomainException(
        CoreErrorCodes.VALIDATION_ERROR,
        'Khoảng ngày thống kê không hợp lệ (fromDate <= toDate, chuẩn ISO-8601)',
      );
    }
    return this.adminDashboardService.getSalesSummaryByRange(from, to);
  }

  async cancelOrder(
    orderId: string,
    reason?: string,
  ): Promise<{ cancelled: true; orderId: string }> {
    if (!this.commandBus) {
      throw new AiAssistantDomainException(
        CoreErrorCodes.SYSTEM_ERROR,
        'CommandBus is not available for admin order cancellation',
      );
    }
    await this.commandBus.execute(new AdminCancelOrderCommand(orderId, reason));
    return { cancelled: true, orderId };
  }
}
