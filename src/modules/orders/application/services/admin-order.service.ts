import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CommandBus } from '@nestjs/cqrs';
import { stringify } from 'csv-stringify';
import { PassThrough, type Readable } from 'node:stream';
import { Prisma, CredentialProvider } from '@prisma/client';
import {
  PrismaService,
  parseDefensivePagination,
  toCappedNumberedPage,
  toOrderId,
  toUserId,
  toSkuCode,
  CsvUtil,
  OrderErrorCodes,
  type NumberedPage,
} from '@/core/index.js';
import type {
  AdminCancelOrder,
  AdminCustomerInfo,
  AdminOrderDetail,
  AdminOrderFilter,
  AdminOrderSummary,
  AdminShipOrderPayload,
  OrderItemView,
  ShippingAddressView,
} from '../admin-order.types.js';
import { AdminCancelOrderCommand } from '../commands/admin-cancel-order.command.js';
import {
  DeliverOrderCommand,
  ShipOrderCommand,
} from '../commands/shipping-commands.js';
import {
  type Order,
  OrderStatus,
  PaymentMethod,
  OrderDomainException,
} from '../../domain/index.js';

interface RawShippingAddress {
  recipientName?: string;
  phone?: string;
  provinceCode?: string | number;
  provinceName?: string;
  wardCode?: string | number;
  wardName?: string;
  street?: string;
  label?: string | null;
}

export interface PendingOrderSkuDemandRow {
  orderId: string;
  orderStatus: OrderStatus;
  orderCreatedAt: Date;
  skuId: string;
  productName: string;
  quantity: number;
}

/** Shown when neither the shipping address nor the account has a name */
const DEFAULT_CUSTOMER_NAME = 'Khách hàng';
const DEFAULT_GHN_DEV_GATEWAY_URL = 'https://dev-online-gateway.ghn.vn';
const DEFAULT_GHN_DEV_TRACKING_URL = 'https://tracking.ghn.dev';

/** The customer's account: the name and the email / phone it was registered with. */
const CUSTOMER_ACCOUNT = {
  select: {
    id: true,
    displayName: true,
    credentials: {
      select: {
        provider: true,
        identifier: true,
      },
    },
  },
} satisfies { select: Prisma.UserSelect };

@Injectable()
export class AdminOrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly commandBus: CommandBus,
    @Optional() private readonly config?: ConfigService,
  ) {}

  async listOrders(
    query: AdminOrderFilter,
  ): Promise<NumberedPage<AdminOrderSummary>> {
    // 1. Parse & chặn trần Deep Offset chuẩn dùng chung
    const { page, limit, skip } = parseDefensivePagination(query);
    const where = this.buildWhere(query);

    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        skip,
        take: limit,
        // Tie-breaker bắt buộc: Đảm bảo thứ tự dòng tất định 100%, không bị đảo dòng ngẫu nhiên
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          items: true,
          user: CUSTOMER_ACCOUNT,
        },
      }),
      this.prisma.order.count({ where }),
    ]);

    const data: AdminOrderSummary[] = orders.map((order) => {
      const addr = this.readAddress(order.shippingAddress);

      const items = order.items.map((it) => ({
        sku: toSkuCode(it.skuId),
        name: it.productName,
        price: Number(it.unitPrice),
        quantity: it.quantity,
      }));

      return {
        id: toOrderId(order.id),
        shortCode: order.id.slice(0, 8),
        userId: toUserId(order.userId),
        customerName: this.recipientOrAccountName(addr, order.user),
        customerPhone: addr.phone || '',
        shippingAddress: this.oneLineAddress(addr),
        items,
        totalAmount: Number(order.total),
        paymentMethod: order.paymentMethod as PaymentMethod,
        status: order.status as OrderStatus,
        createdAt: order.createdAt.toISOString(),
      };
    });

    // 2. Đóng gói kèm Capped Count chuẩn dùng chung
    return toCappedNumberedPage(data, { page, limit, total });
  }

  async getOrderCounts(): Promise<Record<string, number>> {
    const grouped = await this.prisma.order.groupBy({
      by: ['status'],
      _count: { id: true },
    });

    const counts: Record<string, number> = {
      '': 0,
      ALL: 0,
      [OrderStatus.PENDING]: 0,
      [OrderStatus.PAYMENT_PROCESSING]: 0,
      [OrderStatus.CONFIRMED]: 0,
      [OrderStatus.SHIPPING]: 0,
      [OrderStatus.DELIVERED]: 0,
      [OrderStatus.CANCELLED]: 0,
      [OrderStatus.EXPIRED]: 0,
    };

    let totalAll = 0;
    for (const group of grouped) {
      const count = group._count.id;
      counts[group.status] = count;
      totalAll += count;
    }
    counts[''] = totalAll;
    counts.ALL = totalAll;

    return counts;
  }

  async getOrderDetail(id: string): Promise<AdminOrderDetail> {
    const orderId = toOrderId(id);

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: true,
        user: CUSTOMER_ACCOUNT,
        shipment: true,
      },
    });

    if (!order) {
      throw new OrderDomainException(
        OrderErrorCodes.NOT_FOUND,
        `Order ${orderId} not found`,
      );
    }

    const addr = this.readAddress(order.shippingAddress);
    const emailCred = order.user?.credentials?.find(
      (c) => c.provider === CredentialProvider.EMAIL,
    );
    const phoneCred = order.user?.credentials?.find(
      (c) => c.provider === CredentialProvider.PHONE,
    );

    const customerUserId = toUserId(order.userId);
    const customer: AdminCustomerInfo = {
      id: customerUserId,
      fullName:
        order.user?.displayName || addr.recipientName || DEFAULT_CUSTOMER_NAME,
      email: emailCred?.identifier || '',
      phone: addr.phone || phoneCred?.identifier,
    };

    const items: OrderItemView[] = order.items.map((it) => ({
      skuId: toSkuCode(it.skuId),
      productName: it.productName,
      thumbnail: it.thumbnail,
      attributes: (it.attributes as Record<string, string>) || {},
      unitPrice: Number(it.unitPrice),
      quantity: it.quantity,
      lineTotal: Number(it.lineTotal),
    }));

    const shippingAddress: ShippingAddressView = {
      recipientName: addr.recipientName || '',
      phone: addr.phone || '',
      provinceCode: String(addr.provinceCode || ''),
      provinceName: addr.provinceName || '',
      wardCode: String(addr.wardCode || ''),
      wardName: addr.wardName || '',
      street: addr.street || '',
      label: addr.label || null,
    };

    const subtotal = items.reduce((acc, it) => acc + it.lineTotal, 0);

    return {
      id: orderId,
      shortCode: order.id.slice(0, 8),
      userId: customerUserId,
      customer,
      status: order.status as OrderStatus,
      paymentMethod: order.paymentMethod as PaymentMethod,
      subtotal,
      discountAmount: Number(order.discountAmount),
      shippingFee: Number(order.shippingFee ?? 0),
      voucherCode: order.voucherCode,
      total: Number(order.total),
      items,
      shippingAddress,
      shipment: order.shipment
        ? {
            carrier: order.shipment.carrier,
            trackingCode: order.shipment.trackingCode,
            trackingUrl: order.shipment.trackingCode
              ? `${this.resolveGhnTrackingBaseUrl()}/?order_code=${encodeURIComponent(order.shipment.trackingCode)}`
              : null,
            shippingFee: Number(order.shipment.shippingFee),
            codAmount: Number(order.shipment.codAmount),
            weightInGrams: order.shipment.weightInGrams,
            printToken: order.shipment.printToken,
            printA5Url: order.shipment.printToken
              ? `${this.resolveGhnPrintBaseUrl()}/a5/public-api/printA5?token=${encodeURIComponent(order.shipment.printToken)}`
              : null,
            expectedDeliveryAt: order.shipment.expectedDeliveryAt,
            dispatchedAt: order.shipment.dispatchedAt,
          }
        : null,
      expiresAt: order.expiresAt,
      timeline: {
        placedAt: order.createdAt,
        confirmedAt: order.confirmedAt,
        shippedAt: order.shippedAt,
        deliveredAt: order.deliveredAt,
        cancelledAt: order.cancelledAt,
        expiredAt: order.expiredAt,
      },
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
  }

  async cancelOrder(
    id: string,
    dto?: AdminCancelOrder,
  ): Promise<AdminOrderDetail> {
    const orderId = toOrderId(id);
    await this.commandBus.execute<AdminCancelOrderCommand, Order>(
      new AdminCancelOrderCommand(orderId, dto?.reason),
    );
    return this.getOrderDetail(orderId);
  }

  /** CONFIRMED to SHIPPING. Answers with the order as the admin sees it, like `cancelOrder`. */
  async shipOrder(
    id: string,
    payload?: AdminShipOrderPayload,
  ): Promise<AdminOrderDetail> {
    const orderId = toOrderId(id);
    await this.commandBus.execute<ShipOrderCommand, Order>(
      new ShipOrderCommand(orderId, payload),
    );
    return this.getOrderDetail(orderId);
  }

  /** SHIPPING to DELIVERED. Answers with the order as the admin sees it, like `cancelOrder`. */
  async deliverOrder(id: string): Promise<AdminOrderDetail> {
    const orderId = toOrderId(id);
    await this.commandBus.execute<DeliverOrderCommand, Order>(
      new DeliverOrderCommand(orderId),
    );
    return this.getOrderDetail(orderId);
  }

  /** At most CsvUtil.MAX_EXPORT_ROWS rows, streamed chunk by chunk. */
  createOrdersExportStream(query: Partial<AdminOrderFilter> = {}): Readable {
    const outputStream = new PassThrough();
    const stringifier = stringify({
      header: true,
      columns: [
        'Mã đơn hàng',
        'Mã rút gọn',
        'Khách hàng',
        'Số điện thoại',
        'Địa chỉ giao hàng',
        'Phương thức thanh toán',
        'Tổng tiền',
        'Trạng thái',
        'Ngày tạo',
      ],
    });

    stringifier.pipe(outputStream);

    (async () => {
      try {
        const BATCH_SIZE = 500;
        let skip = 0;
        let hasMore = true;

        while (hasMore) {
          const currentTake = Math.min(
            BATCH_SIZE,
            CsvUtil.MAX_EXPORT_ROWS - skip,
          );
          if (currentTake <= 0) {
            break;
          }

          const orders = await this.prisma.order.findMany({
            where: this.buildWhere(query),
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: currentTake,
            skip,
            include: {
              user: {
                select: {
                  displayName: true,
                },
              },
            },
          });

          for (const order of orders) {
            const addr = this.readAddress(order.shippingAddress);
            const customerName = this.recipientOrAccountName(addr, order.user);
            const address = this.oneLineAddress(addr);
            stringifier.write([
              order.id,
              order.id.slice(0, 8),
              this.sanitizeCsvFormula(customerName),
              addr.phone || '',
              this.sanitizeCsvFormula(address),
              order.paymentMethod,
              Number(order.total),
              order.status,
              order.createdAt.toISOString(),
            ]);
          }

          skip += orders.length;
          if (orders.length < currentTake || skip >= CsvUtil.MAX_EXPORT_ROWS) {
            hasMore = false;
          }
        }
        stringifier.end();
      } catch (error) {
        outputStream.destroy(error as Error);
      }
    })();

    return outputStream;
  }

  /** At most CsvUtil.MAX_EXPORT_ROWS rows, newest first. */
  async exportOrdersCsv(
    query: Partial<AdminOrderFilter> = {},
  ): Promise<string> {
    const orders = await this.prisma.order.findMany({
      where: this.buildWhere(query),
      // Bổ sung tie-breaker id: 'desc' đảm bảo thứ tự sắp xếp tất định tuyệt đối
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: CsvUtil.MAX_EXPORT_ROWS,
      include: {
        user: {
          select: {
            displayName: true,
          },
        },
      },
    });

    const header = [
      'Mã đơn hàng',
      'Mã rút gọn',
      'Khách hàng',
      'Số điện thoại',
      'Địa chỉ giao hàng',
      'Phương thức thanh toán',
      'Tổng tiền',
      'Trạng thái',
      'Ngày tạo',
    ];

    const rows = orders.map((order) => {
      const addr = this.readAddress(order.shippingAddress);

      return [
        order.id,
        order.id.slice(0, 8),
        this.recipientOrAccountName(addr, order.user),
        addr.phone || '',
        this.oneLineAddress(addr),
        order.paymentMethod,
        Number(order.total),
        order.status,
        order.createdAt.toISOString(),
      ];
    });

    return CsvUtil.buildCsv(header, rows);
  }

  /** The filters of the list and of the export, so both always show the same orders. */
  private buildWhere(query: Partial<AdminOrderFilter>): Prisma.OrderWhereInput {
    const where: Prisma.OrderWhereInput = {};

    if (query.status) {
      where.status = query.status;
    }

    if (query.paymentMethod) {
      where.paymentMethod = query.paymentMethod;
    }

    if (query.createdFrom || query.createdTo) {
      where.createdAt = {
        gte: query.createdFrom ? new Date(query.createdFrom) : undefined,
        lte: query.createdTo ? new Date(query.createdTo) : undefined,
      };
    }

    if (query.q) {
      const search = query.q.trim();
      where.OR = [
        { id: { contains: search, mode: 'insensitive' } },
        { user: { displayName: { contains: search, mode: 'insensitive' } } },
        {
          user: {
            credentials: {
              some: { identifier: { contains: search, mode: 'insensitive' } },
            },
          },
        },
      ];
    }

    return where;
  }

  private readAddress(shippingAddress: Prisma.JsonValue): RawShippingAddress {
    return (shippingAddress as unknown as RawShippingAddress) || {};
  }

  private oneLineAddress(addr: RawShippingAddress): string {
    return [addr.street, addr.wardName, addr.provinceName]
      .filter(Boolean)
      .join(', ');
  }

  /** Who the parcel is for: the recipient on the address, else the account's name. */
  private recipientOrAccountName(
    addr: RawShippingAddress,
    user: { displayName: string | null } | null,
  ): string {
    return addr.recipientName || user?.displayName || DEFAULT_CUSTOMER_NAME;
  }

  private sanitizeCsvFormula(val: string): string {
    if (typeof val === 'string' && /^[=+\-@\t\r]/.test(val)) {
      return `'${val}`;
    }
    return val;
  }

  /** Derive GHN print origin from GHN_PRINT_BASE_URL, else GHN_API_URL, defaulting to dev sandbox. */
  private resolveGhnPrintBaseUrl(): string {
    const explicit = this.config?.get<string>('GHN_PRINT_BASE_URL')?.trim();
    if (explicit) {
      return explicit.replace(/\/+$/, '');
    }
    const apiUrl = this.config?.get<string>('GHN_API_URL')?.trim();
    if (apiUrl) {
      try {
        return new URL(apiUrl).origin;
      } catch {
        // Fallback to dev sandbox origin when GHN_API_URL is malformed
      }
    }
    return DEFAULT_GHN_DEV_GATEWAY_URL;
  }

  /** Derive GHN tracking base URL from GHN_TRACKING_BASE_URL or GHN_API_URL, defaulting to dev sandbox. */
  private resolveGhnTrackingBaseUrl(): string {
    const explicit = this.config?.get<string>('GHN_TRACKING_BASE_URL')?.trim();
    if (explicit) {
      return explicit.replace(/\/+$/, '');
    }
    const apiUrl = this.config?.get<string>('GHN_API_URL')?.trim();
    if (apiUrl) {
      try {
        const { hostname } = new URL(apiUrl);
        if (hostname === 'online-gateway.ghn.vn') {
          return 'https://donhang.ghn.vn';
        }
      } catch {
        // Fallback to dev sandbox tracking URL
      }
    }
    return DEFAULT_GHN_DEV_TRACKING_URL;
  }

  /** Nhu cầu SKU từ các đơn chưa giao (PENDING/PAYMENT_PROCESSING/CONFIRMED) cho công cụ đối chiếu tồn kho. */
  async listPendingOrderSkuDemands(
    limitOrders: number = 30,
  ): Promise<PendingOrderSkuDemandRow[]> {
    const orders = await this.prisma.order.findMany({
      where: {
        status: {
          in: [
            OrderStatus.PENDING,
            OrderStatus.PAYMENT_PROCESSING,
            OrderStatus.CONFIRMED,
          ],
        },
      },
      orderBy: { createdAt: 'asc' },
      take: Math.min(Math.max(1, limitOrders), 100),
      select: {
        id: true,
        status: true,
        createdAt: true,
        items: {
          select: {
            skuId: true,
            productName: true,
            quantity: true,
          },
        },
      },
    });

    return orders.flatMap((order) =>
      order.items.map((item) => ({
        orderId: order.id,
        orderStatus: order.status as OrderStatus,
        orderCreatedAt: order.createdAt,
        skuId: item.skuId,
        productName: item.productName,
        quantity: item.quantity,
      })),
    );
  }
}
