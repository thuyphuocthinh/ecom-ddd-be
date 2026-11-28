import { Injectable } from '@nestjs/common';
import { AdminDashboardService } from '../../../dashboard/application/services/admin-dashboard.service.js';
import type { InventoryStockFilter } from '../../../inventory/application/admin-inventory.types.js';
import { AdminInventoryService } from '../../../inventory/application/services/admin-inventory.service.js';
import { AdminOrderService } from '../../../orders/application/services/admin-order.service.js';
import type {
  OrderStatus,
  PaymentMethod,
} from '../../../orders/domain/index.js';
import type { IOpsToolPort } from '../../application/ports/ops-tool.port.js';

@Injectable()
export class OpsMcpAdapter implements IOpsToolPort {
  constructor(
    private readonly adminOrderService: AdminOrderService,
    private readonly adminInventoryService: AdminInventoryService,
    private readonly adminDashboardService: AdminDashboardService,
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
}
