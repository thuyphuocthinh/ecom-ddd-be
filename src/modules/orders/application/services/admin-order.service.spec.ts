import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CommandBus } from '@nestjs/cqrs';
import type { ConfigService } from '@nestjs/config';
import { Prisma, CredentialProvider } from '@prisma/client';
import { PrismaService, OrderErrorCodes } from '@/core/index.js';
import { AdminOrderService } from './admin-order.service.js';
import { OrderStatus, PaymentMethod } from '../../domain/index.js';
import { AdminCancelOrderCommand } from '../commands/admin-cancel-order.command.js';
import {
  DeliverOrderCommand,
  ShipOrderCommand,
} from '../commands/shipping-commands.js';

describe('AdminOrderService', () => {
  let service: AdminOrderService;
  let prisma: {
    order: {
      findMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      groupBy: ReturnType<typeof vi.fn>;
    };
  };
  let commandBus: {
    execute: ReturnType<typeof vi.fn>;
  };

  const fakeOrderRow = {
    id: '123e4567-e89b-12d3-a456-426614174000',
    userId: '550e8400-e29b-41d4-a716-446655440000',
    paymentMethod: PaymentMethod.COD,
    status: OrderStatus.CONFIRMED,
    total: new Prisma.Decimal('450000.00'),
    discountAmount: new Prisma.Decimal('50000.00'),
    voucherCode: 'SALE50',
    expiresAt: new Date('2026-10-20T12:00:00Z'),
    confirmedAt: new Date('2026-10-18T10:00:00Z'),
    shippedAt: null,
    deliveredAt: null,
    cancelledAt: null,
    expiredAt: null,
    createdAt: new Date('2026-10-18T09:00:00Z'),
    updatedAt: new Date('2026-10-18T10:00:00Z'),
    shippingAddress: {
      recipientName: 'Nguyễn Văn A',
      phone: '0901234567',
      provinceCode: '01',
      provinceName: 'Hà Nội',
      wardCode: '001',
      wardName: 'Phường Phúc Xá',
      street: '123 Đường Yên Phụ',
    },
    items: [
      {
        id: 'item_1',
        skuId: 'SKU-001',
        productName: 'Áo Thun Basic',
        thumbnail: 'https://example.com/thumb.jpg',
        attributes: { size: 'L', color: 'White' },
        unitPrice: new Prisma.Decimal('225000.00'),
        quantity: 2,
        lineTotal: new Prisma.Decimal('450000.00'),
      },
    ],
    user: {
      id: '550e8400-e29b-41d4-a716-446655440000',
      displayName: 'Nguyễn Văn A',
      credentials: [
        {
          provider: CredentialProvider.EMAIL,
          identifier: 'nguyenvana@gmail.com',
        },
        { provider: CredentialProvider.PHONE, identifier: '0901234567' },
      ],
    },
  };

  beforeEach(() => {
    prisma = {
      order: {
        findMany: vi.fn(),
        count: vi.fn(),
        findUnique: vi.fn(),
        groupBy: vi.fn(),
      },
    };
    commandBus = {
      execute: vi.fn(),
    };

    service = new AdminOrderService(
      prisma as unknown as PrismaService,
      commandBus as unknown as CommandBus,
    );
  });

  describe('listOrders', () => {
    it('returns numbered paginated orders with decimals mapped to numbers', async () => {
      prisma.order.findMany.mockResolvedValue([fakeOrderRow]);
      prisma.order.count.mockResolvedValue(1);

      const result = await service.listOrders({ page: 1, limit: 10 });

      expect(result.data).toHaveLength(1);
      const order = result.data[0];
      expect(order.id).toBe('123e4567-e89b-12d3-a456-426614174000');
      expect(order.shortCode).toBe('123e4567');
      expect(order.customerName).toBe('Nguyễn Văn A');
      expect(order.customerPhone).toBe('0901234567');
      expect(typeof order.totalAmount).toBe('number');
      expect(order.totalAmount).toBe(450000);
      expect(order.items[0].price).toBe(225000);
      expect(typeof order.items[0].price).toBe('number');

      // Check Numbered Pagination Meta
      expect(result.meta).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasMore: false,
        totalCapped: false,
      });

      expect(prisma.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 0,
          take: 10,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
      );
    });

    it('rejects deep pagination when page or skip exceeds safety limit', async () => {
      await expect(
        service.listOrders({ page: 101, limit: 10 }),
      ).rejects.toThrow('Phân trang vượt quá giới hạn tối đa');
    });

    it('caps total count when total exceeds NUMBERED_COUNT_CEILING', async () => {
      prisma.order.findMany.mockResolvedValue([fakeOrderRow]);
      prisma.order.count.mockResolvedValue(1500);

      const result = await service.listOrders({ page: 1, limit: 10 });

      expect(result.meta.total).toBe(1000);
      expect(result.meta.totalCapped).toBe(true);
    });

    it('calculates totalPages and hasMore correctly for multiple pages', async () => {
      prisma.order.findMany.mockResolvedValue([fakeOrderRow]);
      prisma.order.count.mockResolvedValue(25);

      const result = await service.listOrders({ page: 2, limit: 10 });

      expect(result.meta.page).toBe(2);
      expect(result.meta.limit).toBe(10);
      expect(result.meta.total).toBe(25);
      expect(result.meta.totalPages).toBe(3);
      expect(result.meta.hasMore).toBe(true);

      expect(prisma.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 10,
          take: 10,
        }),
      );
    });

    it('applies filters for status, paymentMethod, date range, and search q', async () => {
      prisma.order.findMany.mockResolvedValue([]);
      prisma.order.count.mockResolvedValue(0);

      await service.listOrders({
        page: 1,
        limit: 20,
        status: OrderStatus.CONFIRMED,
        paymentMethod: PaymentMethod.COD,
        createdFrom: '2026-10-01T00:00:00Z',
        createdTo: '2026-10-18T23:59:59Z',
        q: 'Nguyễn',
      });

      expect(prisma.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            status: OrderStatus.CONFIRMED,
            paymentMethod: PaymentMethod.COD,
            createdAt: {
              gte: new Date('2026-10-01T00:00:00Z'),
              lte: new Date('2026-10-18T23:59:59Z'),
            },
            OR: [
              { id: { contains: 'Nguyễn', mode: 'insensitive' } },
              {
                user: {
                  displayName: { contains: 'Nguyễn', mode: 'insensitive' },
                },
              },
              {
                user: {
                  credentials: {
                    some: {
                      identifier: { contains: 'Nguyễn', mode: 'insensitive' },
                    },
                  },
                },
              },
            ],
          },
        }),
      );
    });
  });

  describe('getOrderCounts', () => {
    it('aggregates counts by status and provides overall total in ""', async () => {
      prisma.order.groupBy.mockResolvedValue([
        { status: OrderStatus.PENDING, _count: { id: 5 } },
        { status: OrderStatus.CONFIRMED, _count: { id: 12 } },
        { status: OrderStatus.SHIPPING, _count: { id: 3 } },
        { status: OrderStatus.DELIVERED, _count: { id: 50 } },
        { status: OrderStatus.CANCELLED, _count: { id: 2 } },
      ]);

      const counts = await service.getOrderCounts();

      expect(counts['']).toBe(72);
      expect(counts.ALL).toBe(72);
      expect(counts[OrderStatus.PENDING]).toBe(5);
      expect(counts[OrderStatus.PAYMENT_PROCESSING]).toBe(0);
      expect(counts[OrderStatus.CONFIRMED]).toBe(12);
      expect(counts[OrderStatus.SHIPPING]).toBe(3);
      expect(counts[OrderStatus.DELIVERED]).toBe(50);
      expect(counts[OrderStatus.CANCELLED]).toBe(2);
      expect(counts[OrderStatus.EXPIRED]).toBe(0);
    });
  });

  describe('getOrderDetail', () => {
    it('returns full order detail with customer credentials and numerical prices', async () => {
      prisma.order.findUnique.mockResolvedValue(fakeOrderRow);

      const detail = await service.getOrderDetail(
        '123e4567-e89b-12d3-a456-426614174000',
      );

      expect(detail.id).toBe('123e4567-e89b-12d3-a456-426614174000');
      expect(detail.customer.email).toBe('nguyenvana@gmail.com');
      expect(detail.customer.phone).toBe('0901234567');
      expect(detail.total).toBe(450000);
      expect(typeof detail.total).toBe('number');
      expect(detail.discountAmount).toBe(50000);
      expect(detail.subtotal).toBe(450000);
      expect(detail.items[0].unitPrice).toBe(225000);
      expect(detail.items[0].lineTotal).toBe(450000);
    });

    it('throws OrderDomainException when order does not exist', async () => {
      prisma.order.findUnique.mockResolvedValue(null);

      await expect(
        service.getOrderDetail('00000000-0000-4000-8000-000000000000'),
      ).rejects.toMatchObject({
        code: OrderErrorCodes.NOT_FOUND.code,
      });
    });

    it('throws DomainException when order id is not a valid UUID (boundary defense)', async () => {
      await expect(
        service.getOrderDetail('invalid-order-uuid'),
      ).rejects.toThrow();
    });

    it('derives printA5Url from GHN_API_URL when GHN_PRINT_BASE_URL is unset and defaults trackingUrl to dev', async () => {
      const mockConfig = {
        get: vi.fn((key: string) => {
          if (key === 'GHN_API_URL') {
            return 'https://dev-online-gateway.ghn.vn/shiip/public-api';
          }
          return undefined;
        }),
      } as unknown as ConfigService;

      const configuredService = new AdminOrderService(
        prisma as unknown as PrismaService,
        commandBus as unknown as CommandBus,
        mockConfig,
      );

      prisma.order.findUnique.mockResolvedValue({
        ...fakeOrderRow,
        status: OrderStatus.SHIPPING,
        shipment: {
          carrier: 'GHN',
          trackingCode: 'GHN-DEV-001',
          shippingFee: new Prisma.Decimal('30000'),
          codAmount: new Prisma.Decimal('0'),
          weightInGrams: 500,
          printToken: 'print-tok-1',
          expectedDeliveryAt: null,
          dispatchedAt: new Date('2026-10-18T12:00:00Z'),
        },
      });

      const detail = await configuredService.getOrderDetail(
        '123e4567-e89b-12d3-a456-426614174000',
      );

      expect(detail.shipment?.printA5Url).toBe(
        'https://dev-online-gateway.ghn.vn/a5/public-api/printA5?token=print-tok-1',
      );
      expect(detail.shipment?.trackingUrl).toBe(
        'https://tracking.ghn.dev/?order_code=GHN-DEV-001',
      );
    });

    it('falls back to dev sandbox GHN URLs when ConfigService is not provided', async () => {
      prisma.order.findUnique.mockResolvedValue({
        ...fakeOrderRow,
        status: OrderStatus.SHIPPING,
        shipment: {
          carrier: 'GHN',
          trackingCode: 'GHN-DEV-002',
          shippingFee: new Prisma.Decimal('30000'),
          codAmount: new Prisma.Decimal('0'),
          weightInGrams: 500,
          printToken: 'print-tok-2',
          expectedDeliveryAt: null,
          dispatchedAt: new Date('2026-10-18T12:00:00Z'),
        },
      });

      const detail = await service.getOrderDetail(
        '123e4567-e89b-12d3-a456-426614174000',
      );

      expect(detail.shipment?.printA5Url).toBe(
        'https://dev-online-gateway.ghn.vn/a5/public-api/printA5?token=print-tok-2',
      );
      expect(detail.shipment?.trackingUrl).toBe(
        'https://tracking.ghn.dev/?order_code=GHN-DEV-002',
      );
    });
  });

  describe('cancelOrder', () => {
    it('executes AdminCancelOrderCommand and returns updated detail', async () => {
      prisma.order.findUnique.mockResolvedValue({
        ...fakeOrderRow,
        status: OrderStatus.CANCELLED,
        cancelledAt: new Date('2026-10-18T11:00:00Z'),
      });

      const result = await service.cancelOrder(
        '123e4567-e89b-12d3-a456-426614174000',
        {
          reason: 'Khách muốn đổi sang sản phẩm khác',
        },
      );

      expect(commandBus.execute).toHaveBeenCalledWith(
        expect.any(AdminCancelOrderCommand),
      );
      expect(result.status).toBe(OrderStatus.CANCELLED);
    });

    it('throws DomainException on invalid UUID in cancelOrder', async () => {
      await expect(service.cancelOrder('invalid-id')).rejects.toThrow();
    });
  });

  describe('shipOrder and deliverOrder', () => {
    it('shipOrder executes ShipOrderCommand and answers with the admin order detail', async () => {
      prisma.order.findUnique.mockResolvedValue({
        ...fakeOrderRow,
        status: OrderStatus.SHIPPING,
        shippedAt: new Date('2026-10-18T12:00:00Z'),
      });

      const result = await service.shipOrder(
        '123e4567-e89b-12d3-a456-426614174000',
      );

      expect(commandBus.execute).toHaveBeenCalledWith(
        expect.any(ShipOrderCommand),
      );
      expect(commandBus.execute.mock.calls[0][0]).toMatchObject({
        orderId: '123e4567-e89b-12d3-a456-426614174000',
      });
      expect(result.status).toBe(OrderStatus.SHIPPING);
      expect(result.customer).toBeDefined();
      expect(result.timeline.shippedAt).toEqual(
        new Date('2026-10-18T12:00:00Z'),
      );
    });

    it('deliverOrder executes DeliverOrderCommand and answers with the admin order detail', async () => {
      prisma.order.findUnique.mockResolvedValue({
        ...fakeOrderRow,
        status: OrderStatus.DELIVERED,
      });

      const result = await service.deliverOrder(
        '123e4567-e89b-12d3-a456-426614174000',
      );

      expect(commandBus.execute).toHaveBeenCalledWith(
        expect.any(DeliverOrderCommand),
      );
      expect(result.status).toBe(OrderStatus.DELIVERED);
    });

    it('does not read the order when the command is refused', async () => {
      commandBus.execute.mockRejectedValue(new Error('not CONFIRMED'));

      await expect(
        service.shipOrder('123e4567-e89b-12d3-a456-426614174000'),
      ).rejects.toThrow('not CONFIRMED');
      expect(prisma.order.findUnique).not.toHaveBeenCalled();
    });

    it('throws DomainException on invalid UUID in shipOrder and deliverOrder', async () => {
      await expect(service.shipOrder('not-a-uuid')).rejects.toThrow();
      await expect(service.deliverOrder('not-a-uuid')).rejects.toThrow();
    });
  });

  describe('exportOrdersCsv', () => {
    it('generates CSV with UTF-8 BOM, headers, and properly formatted rows', async () => {
      prisma.order.findMany.mockResolvedValue([fakeOrderRow]);

      const csv = await service.exportOrdersCsv({
        status: OrderStatus.CONFIRMED,
      });

      expect(prisma.order.findMany).toHaveBeenCalled();
      expect(csv.startsWith('\uFEFF')).toBe(true);
      expect(csv).toContain('"Mã đơn hàng","Mã rút gọn","Khách hàng"');
      expect(csv).toContain('"123e4567-e89b-12d3-a456-426614174000"');
      expect(csv).toContain('"123e4567"');
      expect(csv).toContain('"Nguyễn Văn A"');
      expect(csv).toContain('"0901234567"');
      expect(csv).toContain('"450000"');
      expect(csv).toContain('"CONFIRMED"');
    });

    it('reads at most 10000 rows and uses the same filter as the list', async () => {
      prisma.order.findMany.mockResolvedValue([]);
      prisma.order.count.mockResolvedValue(0);
      const filter = { status: OrderStatus.SHIPPING, q: ' Nguyễn ' };

      await service.listOrders({ ...filter, page: 1, limit: 10 });
      await service.exportOrdersCsv(filter);

      const [listCall, exportCall] = prisma.order.findMany.mock.calls;
      expect(exportCall[0].take).toBe(10_000);
      expect(exportCall[0].where).toEqual(listCall[0].where);
      expect(exportCall[0].orderBy).toEqual([
        { createdAt: 'desc' },
        { id: 'desc' },
      ]);
    });

    it('turns a customer name that looks like a formula into plain text', async () => {
      prisma.order.findMany.mockResolvedValue([
        {
          ...fakeOrderRow,
          shippingAddress: {
            ...(fakeOrderRow.shippingAddress as object),
            recipientName: '=HYPERLINK("http://evil")',
          },
        },
      ]);

      const csv = await service.exportOrdersCsv({});

      expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
    });

    it('generates CSV header only when no orders match criteria', async () => {
      prisma.order.findMany.mockResolvedValue([]);

      const csv = await service.exportOrdersCsv({});

      expect(csv.startsWith('\uFEFF')).toBe(true);
      const lines = csv.slice(1).trim().split('\r\n');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain('"Mã đơn hàng"');
    });
  });

  describe('listPendingOrderSkuDemands', () => {
    it('flattens pending/confirmed order items for SKU stock risk checks and clamps limit', async () => {
      const createdAt = new Date('2026-11-29T08:00:00Z');
      prisma.order.findMany.mockResolvedValue([
        {
          id: 'ord-1',
          status: OrderStatus.PENDING,
          createdAt,
          items: [
            { skuId: 'sku-1', productName: 'Áo thun', quantity: 2 },
            { skuId: 'sku-2', productName: 'Quần jean', quantity: 1 },
          ],
        },
      ]);

      const rows = await service.listPendingOrderSkuDemands(500);

      expect(prisma.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: 100,
          where: {
            status: {
              in: [
                OrderStatus.PENDING,
                OrderStatus.PAYMENT_PROCESSING,
                OrderStatus.CONFIRMED,
              ],
            },
          },
        }),
      );
      expect(rows).toEqual([
        {
          orderId: 'ord-1',
          orderStatus: OrderStatus.PENDING,
          orderCreatedAt: createdAt,
          skuId: 'sku-1',
          productName: 'Áo thun',
          quantity: 2,
        },
        {
          orderId: 'ord-1',
          orderStatus: OrderStatus.PENDING,
          orderCreatedAt: createdAt,
          skuId: 'sku-2',
          productName: 'Quần jean',
          quantity: 1,
        },
      ]);
    });
  });
});
