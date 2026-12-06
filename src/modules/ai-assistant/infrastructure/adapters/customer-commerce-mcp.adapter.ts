import { Injectable, Optional } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { CursorPage, CursorPageMeta } from '@/core/index.js';
import {
  AddCartItemCommand,
  ClearCartCommand,
  GetCartQuery,
  RemoveCartItemCommand,
  SetCartItemQuantityCommand,
  type CartItemResult,
} from '../../../cart/application/index.js';
import type { CartView } from '../../../cart/domain/index.js';
import { NotificationQueryService } from '../../../notifications/application/index.js';
import {
  NotificationScope,
  type NotificationCursorPage,
} from '../../../notifications/domain/index.js';
import {
  CancelOrderCommand,
  CountOrdersByStatusQuery,
  GetOrderQuery,
  ListOrdersQuery,
} from '../../../orders/application/index.js';
import type {
  Order,
  OrderStatus,
  OrderStatusCounts,
} from '../../../orders/domain/index.js';
import { ListOrderPaymentsQuery } from '../../../payments/application/index.js';
import { PaymentStatus, type Payment } from '../../../payments/domain/index.js';
import {
  GetOrderReviewStatusQuery,
  type OrderReviewStatusView,
} from '../../../reviews/application/index.js';
import { ShippingService } from '../../../shipping/application/services/shipping.service.js';
import {
  AddAddressCommand,
  GetMeQuery,
  ListAddressesQuery,
  SetDefaultAddressCommand,
} from '../../../users/application/index.js';
import type { Address, User } from '../../../users/domain/index.js';
import {
  ListVouchersQuery,
  PreviewVoucherQuery,
  type VoucherListItem,
  type VoucherPreview,
} from '../../../vouchers/application/index.js';
import type {
  ICustomerCommercePort,
  McpAddAddressInput,
  McpAddressSummary,
  McpBestVoucherResult,
  McpCancelOrderResult,
  McpCartSummary,
  McpCustomerNotificationsResult,
  McpCustomerProfileView,
  McpOrderDetailView,
  McpOrderPaymentSummaryView,
  McpOrderReviewStatusResult,
  McpOrderSummaryView,
  McpReorderResult,
  McpReorderSkippedItem,
  McpVoucherPreviewResult,
} from '../../application/ports/customer-commerce.port.js';

@Injectable()
export class CustomerCommerceMcpAdapter implements ICustomerCommercePort {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly commandBus: CommandBus,
    private readonly shippingService: ShippingService,
    @Optional()
    private readonly notificationQueryService?: NotificationQueryService,
  ) {}

  async getCart(userId: string): Promise<McpCartSummary> {
    return this.queryBus.execute<GetCartQuery, CartView>(
      new GetCartQuery(userId),
    );
  }

  addToCart(
    userId: string,
    skuId: string,
    quantity: number,
  ): Promise<CartItemResult> {
    return this.commandBus.execute<AddCartItemCommand, CartItemResult>(
      new AddCartItemCommand(userId, skuId, quantity),
    );
  }

  setCartItemQuantity(
    userId: string,
    skuId: string,
    quantity: number,
  ): Promise<CartItemResult> {
    return this.commandBus.execute<SetCartItemQuantityCommand, CartItemResult>(
      new SetCartItemQuantityCommand(userId, skuId, quantity),
    );
  }

  async removeCartItem(userId: string, skuId: string): Promise<void> {
    await this.commandBus.execute(new RemoveCartItemCommand(userId, skuId));
  }

  async clearCart(userId: string): Promise<{ cleared: true }> {
    await this.commandBus.execute(new ClearCartCommand(userId));
    return { cleared: true };
  }

  listVouchers(userId: string): Promise<VoucherListItem[]> {
    return this.queryBus.execute<ListVouchersQuery, VoucherListItem[]>(
      new ListVouchersQuery(userId),
    );
  }

  async findBestVoucherForCart(userId: string): Promise<McpBestVoucherResult> {
    const [cart, vouchers] = await Promise.all([
      this.getCart(userId),
      this.listVouchers(userId),
    ]);

    const eligible = vouchers
      .filter((v) => v.usable && (v.discountAmount ?? 0) > 0)
      .sort((a, b) => {
        const diff = (b.discountAmount ?? 0) - (a.discountAmount ?? 0);
        return diff !== 0
          ? diff
          : new Date(a.endsAt).getTime() - new Date(b.endsAt).getTime();
      });

    const top = eligible[0];
    return {
      cartSubtotal: cart.subtotal,
      bestVoucher: top
        ? {
            code: top.code,
            name: top.name,
            discountType: top.discountType,
            discountAmount: top.discountAmount ?? 0,
            estimatedTotal: Math.max(
              0,
              cart.subtotal - (top.discountAmount ?? 0),
            ),
            endsAt: new Date(top.endsAt).toISOString(),
          }
        : null,
      eligibleCount: eligible.length,
      totalChecked: vouchers.length,
    };
  }

  previewVoucher(
    userId: string,
    code: string,
  ): Promise<McpVoucherPreviewResult> {
    return this.queryBus.execute<PreviewVoucherQuery, VoucherPreview>(
      new PreviewVoucherQuery(userId, code),
    );
  }

  async listAddresses(userId: string): Promise<McpAddressSummary[]> {
    const addresses = await this.queryBus.execute<
      ListAddressesQuery,
      Address[]
    >(new ListAddressesQuery(userId));

    return addresses.map((addr) => this.mapAddressSummary(addr));
  }

  async addMyAddress(
    userId: string,
    input: McpAddAddressInput,
  ): Promise<McpAddressSummary> {
    const addr = await this.commandBus.execute<AddAddressCommand, Address>(
      new AddAddressCommand(userId, input),
    );
    return this.mapAddressSummary(addr);
  }

  async setDefaultAddress(
    userId: string,
    addressId: string,
  ): Promise<McpAddressSummary> {
    const addr = await this.commandBus.execute<
      SetDefaultAddressCommand,
      Address
    >(new SetDefaultAddressCommand(userId, addressId));
    return this.mapAddressSummary(addr);
  }

  private mapAddressSummary(addr: Address): McpAddressSummary {
    return {
      id: addr.id,
      label: addr.label,
      recipientName: addr.recipientName,
      phone: addr.phone,
      street: addr.street,
      wardName: addr.wardName,
      provinceName: addr.provinceName,
      isDefault: addr.isDefault,
    };
  }

  estimateShippingFee(params: {
    userId: string;
    addressId?: string;
    wardCode?: string;
    weightInGrams?: number;
  }): Promise<{ shippingFee: number }> {
    return this.shippingService.estimateFeeForUser(params);
  }

  async listOrders(params: {
    userId: string;
    limit: number;
    cursor?: string;
    status?: string;
  }): Promise<{ data: McpOrderSummaryView[]; meta: CursorPageMeta }> {
    const page = await this.queryBus.execute<
      ListOrdersQuery,
      CursorPage<Order>
    >(
      new ListOrdersQuery(
        params.userId,
        params.limit,
        params.cursor,
        params.status ? { statuses: [params.status as OrderStatus] } : {},
      ),
    );

    return {
      data: page.data.map((order) => ({
        id: order.id,
        status: order.status,
        paymentMethod: order.paymentMethod,
        total: order.total,
        itemCount: order.itemCount,
        createdAt: order.createdAt.toISOString(),
      })),
      meta: page.meta,
    };
  }

  async getOrderDetail(
    userId: string,
    orderId: string,
  ): Promise<McpOrderDetailView> {
    const order = await this.queryBus.execute<GetOrderQuery, Order>(
      new GetOrderQuery(userId, orderId),
    );

    return {
      id: order.id,
      status: order.status,
      paymentMethod: order.paymentMethod,
      subtotal: order.subtotal,
      discountAmount: order.discountAmount,
      shippingFee: order.shippingFee,
      total: order.total,
      voucherCode: order.voucherCode,
      shippingAddress: order.shippingAddress,
      items: order.items,
      createdAt: order.createdAt.toISOString(),
    };
  }

  async cancelMyOrder(
    userId: string,
    orderId: string,
  ): Promise<McpCancelOrderResult> {
    await this.commandBus.execute(new CancelOrderCommand(userId, orderId));
    return { cancelled: true, orderId };
  }

  async reorderFromOrder(
    userId: string,
    orderId: string,
  ): Promise<McpReorderResult> {
    const order = await this.queryBus.execute<GetOrderQuery, Order>(
      new GetOrderQuery(userId, orderId),
    );
    const addedSkuIds: string[] = [];
    const skipped: McpReorderSkippedItem[] = [];

    for (const item of order.items) {
      try {
        await this.commandBus.execute(
          new AddCartItemCommand(userId, item.skuId, item.quantity),
        );
        addedSkuIds.push(item.skuId);
      } catch (error) {
        skipped.push({
          skuId: item.skuId,
          productName: item.productName,
          reason: error instanceof Error ? error.message : 'Unable to add item',
        });
      }
    }

    return {
      orderId,
      addedCount: addedSkuIds.length,
      addedSkuIds,
      skipped,
    };
  }

  async getOrderCounts(userId: string): Promise<Record<string, number>> {
    const counts = await this.queryBus.execute<
      CountOrdersByStatusQuery,
      OrderStatusCounts
    >(new CountOrdersByStatusQuery(userId));
    return counts as unknown as Record<string, number>;
  }

  async listOrderPayments(
    userId: string,
    orderId: string,
  ): Promise<McpOrderPaymentSummaryView[]> {
    const payments = await this.queryBus.execute<
      ListOrderPaymentsQuery,
      Payment[]
    >(new ListOrderPaymentsQuery(userId, orderId));

    return payments.map((p) => {
      const payable = p.status === PaymentStatus.INITIATED;
      return {
        id: p.id,
        orderId: p.orderId,
        status: p.status,
        amount: p.amount,
        payUrl: payable ? p.payUrl : null,
        hasQrCode: payable && Boolean(p.qrCode),
        expiresAt: p.expiresAt ? p.expiresAt.toISOString() : null,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      };
    });
  }

  async getOrderReviewStatus(
    userId: string,
    orderId: string,
  ): Promise<McpOrderReviewStatusResult> {
    const view = await this.queryBus.execute<
      GetOrderReviewStatusQuery,
      OrderReviewStatusView
    >(new GetOrderReviewStatusQuery(userId, orderId));

    return {
      orderId: view.orderId,
      orderStatus: view.orderStatus,
      items: view.items.map((item) => ({
        skuId: item.skuId,
        reviewed: item.reviewed,
        review: item.review
          ? {
              id: item.review.id,
              rating: item.review.rating,
              comment: item.review.comment,
              createdAt: item.review.createdAt.toISOString(),
            }
          : null,
      })),
    };
  }

  async getMyProfile(userId: string): Promise<McpCustomerProfileView> {
    const user = await this.queryBus.execute<GetMeQuery, User>(
      new GetMeQuery(userId),
    );
    return {
      id: user.id,
      displayName: user.displayName,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt.toISOString(),
    };
  }

  async listMyNotifications(params: {
    userId: string;
    unreadOnly?: boolean;
    limit?: number;
    cursor?: string;
  }): Promise<McpCustomerNotificationsResult> {
    if (!this.notificationQueryService) {
      throw new Error('Notification service is unavailable');
    }

    const [unreadCount, page] = await Promise.all([
      this.notificationQueryService.getUnreadCount(
        params.userId,
        NotificationScope.CUSTOMER,
      ),
      this.notificationQueryService.list({
        userId: params.userId,
        scope: NotificationScope.CUSTOMER,
        unreadOnly: params.unreadOnly,
        limit: params.limit ?? 10,
        cursor: params.cursor,
      }) as Promise<NotificationCursorPage>,
    ]);

    return {
      unreadCount,
      items: page.data.map((n) => ({
        id: n.id,
        category: n.category,
        type: n.type,
        targetType: n.targetType,
        targetId: n.targetId,
        title: n.title,
        body: n.body,
        readAt: n.readAt ? n.readAt.toISOString() : null,
        createdAt: n.createdAt.toISOString(),
      })),
      meta: page.meta,
    };
  }
}
