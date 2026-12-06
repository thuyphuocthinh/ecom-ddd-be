import { Injectable, Optional } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { CoreErrorCodes, type CursorPage } from '@/core/index.js';
import {
  GetProductByIdQuery,
  GetProductCountsQuery,
  GetProductsQuery,
  PublishProductCommand,
  UnpublishProductCommand,
} from '../../../catalog/application/index.js';
import type {
  Product,
  ProductStatus,
  ProductStatusCounts,
} from '../../../catalog/domain/index.js';
import { AdminDashboardService } from '../../../dashboard/application/services/admin-dashboard.service.js';
import type { InventoryStockFilter } from '../../../inventory/application/admin-inventory.types.js';
import { AdminInventoryService } from '../../../inventory/application/services/admin-inventory.service.js';
import { AdminCancelOrderCommand } from '../../../orders/application/index.js';
import { AdminOrderService } from '../../../orders/application/services/admin-order.service.js';
import type {
  OrderStatus,
  PaymentMethod,
} from '../../../orders/domain/index.js';
import { AdminVoucherService } from '../../../vouchers/application/services/admin-voucher.service.js';
import type { VoucherStatus } from '../../../vouchers/domain/index.js';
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
    @Optional()
    private readonly queryBus?: QueryBus,
    @Optional()
    private readonly adminVoucherService?: AdminVoucherService,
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
    const commandBus = this.requireCommandBus('admin order cancellation');
    await commandBus.execute(new AdminCancelOrderCommand(orderId, reason));
    return { cancelled: true, orderId };
  }

  shipOrder(
    orderId: string,
    payload?: {
      weightInGrams?: number;
      length?: number;
      width?: number;
      height?: number;
      note?: string;
      requiredNote?: 'CHOXEMHANGKHONGTHU' | 'CHOTHUBANG' | 'KHONGCHOXEMHANG';
    },
  ): Promise<unknown> {
    return this.adminOrderService.shipOrder(orderId, payload);
  }

  deliverOrder(orderId: string): Promise<unknown> {
    return this.adminOrderService.deliverOrder(orderId);
  }

  adjustInventoryStock(skuId: string, totalStock: number): Promise<unknown> {
    return this.adminInventoryService.adjustStock(skuId, { totalStock });
  }

  async listProducts(params: {
    limit?: number;
    cursor?: string;
    categoryId?: string;
    search?: string;
    status?: string;
  }): Promise<unknown> {
    const queryBus = this.requireQueryBus('admin product listing');
    const page = await queryBus.execute<GetProductsQuery, CursorPage<Product>>(
      new GetProductsQuery(
        params.limit ?? 20,
        params.cursor,
        params.categoryId,
        params.search,
        params.status as ProductStatus | undefined,
      ),
    );
    return {
      data: page.data.map((product) => this.mapAdminProductView(product)),
      meta: page.meta,
    };
  }

  getProductCounts(): Promise<unknown> {
    const queryBus = this.requireQueryBus('admin product counts');
    return queryBus.execute<GetProductCountsQuery, ProductStatusCounts>(
      new GetProductCountsQuery(),
    );
  }

  async getProductDetail(productId: string): Promise<unknown> {
    const queryBus = this.requireQueryBus('admin product detail');
    const product = await queryBus.execute<GetProductByIdQuery, Product>(
      new GetProductByIdQuery(productId),
    );
    return this.mapAdminProductView(product);
  }

  async setProductPublish(
    productId: string,
    published: boolean,
  ): Promise<unknown> {
    const commandBus = this.requireCommandBus('admin product publish');
    const product = await commandBus.execute<
      PublishProductCommand | UnpublishProductCommand,
      Product
    >(
      published
        ? new PublishProductCommand(productId)
        : new UnpublishProductCommand(productId),
    );
    return this.mapAdminProductView(product);
  }

  listVouchers(params: {
    page?: number;
    limit?: number;
    status?: string;
    search?: string;
  }): Promise<unknown> {
    const voucherService = this.requireVoucherService();
    return voucherService.listVouchers({
      page: params.page ?? 1,
      limit: params.limit ?? 20,
      status: params.status as VoucherStatus | undefined,
      q: params.search,
    });
  }

  getVoucherKpis(): Promise<unknown> {
    return this.requireVoucherService().getVoucherKpis();
  }

  toggleVoucherStatus(voucherId: string, active: boolean): Promise<unknown> {
    return this.requireVoucherService().updateVoucherStatus(voucherId, active);
  }

  private mapAdminProductView(product: Product) {
    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      status: product.status,
      categoryId: product.categoryId,
      categoryName: product.categoryName,
      minPrice: product.minPrice,
      onSale: product.onSale,
      discountPercent: product.discountPercent,
      ratingAvg: product.ratingAvg,
      reviewCount: product.reviewCount,
      skus: product.skus.map((sku) => ({
        id: sku.id,
        skuCode: sku.skuCode,
        price: sku.price.amount,
        compareAtPrice: sku.compareAtPrice ? sku.compareAtPrice.amount : null,
        attributes: sku.attributes.toPlainObject(),
      })),
    };
  }

  private requireCommandBus(action: string): CommandBus {
    if (!this.commandBus) {
      throw new AiAssistantDomainException(
        CoreErrorCodes.SYSTEM_ERROR,
        `CommandBus is not available for ${action}`,
      );
    }
    return this.commandBus;
  }

  private requireQueryBus(action: string): QueryBus {
    if (!this.queryBus) {
      throw new AiAssistantDomainException(
        CoreErrorCodes.SYSTEM_ERROR,
        `QueryBus is not available for ${action}`,
      );
    }
    return this.queryBus;
  }

  private requireVoucherService(): AdminVoucherService {
    if (!this.adminVoucherService) {
      throw new AiAssistantDomainException(
        CoreErrorCodes.SYSTEM_ERROR,
        'AdminVoucherService is not available',
      );
    }
    return this.adminVoucherService;
  }
}
