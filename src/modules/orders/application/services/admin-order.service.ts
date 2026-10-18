import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { Prisma, CredentialProvider } from '@prisma/client';
import {
  PrismaService,
  toAdminPage,
  parseNumberedPagination,
  CsvUtil,
  OrderErrorCodes,
  type PagedResult,
} from '@/core/index.js';
import {
  AdminCancelOrderDto,
  AdminCustomerInfoDto,
  AdminListOrdersQueryDto,
  AdminOrderDetailDto,
  AdminOrderSummaryDto,
} from '../../presentation/dtos/admin-order.dto.js';
import {
  OrderItemResponseDto,
  ShippingAddressResponseDto,
} from '../../presentation/dtos/order.dto.js';
import { AdminCancelOrderCommand } from '../commands/admin-cancel-order.command.js';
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

@Injectable()
export class AdminOrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly commandBus: CommandBus,
  ) {}

  async listOrders(
    query: AdminListOrdersQueryDto,
  ): Promise<PagedResult<AdminOrderSummaryDto>> {
    const { page, limit, skip } = parseNumberedPagination(query);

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

    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          items: true,
          user: {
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
          },
        },
      }),
      this.prisma.order.count({ where }),
    ]);

    const data: AdminOrderSummaryDto[] = orders.map((order) => {
      const addr =
        (order.shippingAddress as unknown as RawShippingAddress) || {};
      const fullAddress = [addr.street, addr.wardName, addr.provinceName]
        .filter(Boolean)
        .join(', ');

      const items = (order.items || []).map((it) => ({
        sku: it.skuId,
        name: it.productName,
        price: Number(it.unitPrice),
        quantity: it.quantity,
      }));

      return {
        id: order.id,
        shortCode: order.id.slice(0, 8),
        userId: order.userId,
        customerName:
          addr.recipientName || order.user?.displayName || 'Khách hàng',
        customerPhone: addr.phone || '',
        shippingAddress: fullAddress,
        items,
        totalAmount: Number(order.total),
        paymentMethod: order.paymentMethod as PaymentMethod,
        status: order.status as OrderStatus,
        createdAt: order.createdAt.toISOString(),
      };
    });

    return toAdminPage(data, {
      page,
      limit,
      total,
    });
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

  async getOrderDetail(id: string): Promise<AdminOrderDetailDto> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        items: true,
        user: {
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
        },
      },
    });

    if (!order) {
      throw new OrderDomainException(
        OrderErrorCodes.NOT_FOUND,
        `Order ${id} not found`,
      );
    }

    const addr = (order.shippingAddress as unknown as RawShippingAddress) || {};
    const emailCred = order.user?.credentials?.find(
      (c) => c.provider === CredentialProvider.EMAIL,
    );
    const phoneCred = order.user?.credentials?.find(
      (c) => c.provider === CredentialProvider.PHONE,
    );

    const customer: AdminCustomerInfoDto = {
      id: order.userId,
      fullName: order.user?.displayName || addr.recipientName || 'Khách hàng',
      email: emailCred?.identifier || '',
      phone: addr.phone || phoneCred?.identifier,
    };

    const items: OrderItemResponseDto[] = (order.items || []).map((it) => ({
      skuId: it.skuId,
      productName: it.productName,
      thumbnail: it.thumbnail,
      attributes: (it.attributes as Record<string, string>) || {},
      unitPrice: Number(it.unitPrice),
      quantity: it.quantity,
      lineTotal: Number(it.lineTotal),
    }));

    const shippingAddress: ShippingAddressResponseDto = {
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
      id: order.id,
      shortCode: order.id.slice(0, 8),
      userId: order.userId,
      customer,
      status: order.status as OrderStatus,
      paymentMethod: order.paymentMethod as PaymentMethod,
      subtotal,
      discountAmount: Number(order.discountAmount),
      voucherCode: order.voucherCode,
      total: Number(order.total),
      items,
      shippingAddress,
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
    dto?: AdminCancelOrderDto,
  ): Promise<AdminOrderDetailDto> {
    await this.commandBus.execute<AdminCancelOrderCommand, Order>(
      new AdminCancelOrderCommand(id, dto?.reason),
    );
    return this.getOrderDetail(id);
  }

  async exportOrdersCsv(
    query: Partial<AdminListOrdersQueryDto> = {},
  ): Promise<string> {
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

    const orders = await this.prisma.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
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
      const addr =
        (order.shippingAddress as unknown as RawShippingAddress) || {};
      const fullAddress = [addr.street, addr.wardName, addr.provinceName]
        .filter(Boolean)
        .join(', ');
      const customerName =
        addr.recipientName || order.user?.displayName || 'Khách hàng';
      const phone = addr.phone || '';

      return [
        order.id,
        order.id.slice(0, 8),
        customerName,
        phone,
        fullAddress,
        order.paymentMethod,
        Number(order.total),
        order.status,
        order.createdAt.toISOString(),
      ];
    });

    return CsvUtil.buildCsv(header, rows);
  }
}
