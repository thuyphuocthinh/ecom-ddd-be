import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CommandBus } from '@nestjs/cqrs';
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
    id: 'ord_123456789',
    userId: 'usr_abc',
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
      id: 'usr_abc',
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
      expect(order.id).toBe('ord_123456789');
      expect(order.shortCode).toBe('ord_1234');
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
          orderBy: { createdAt: 'desc' },
        }),
      );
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

      const detail = await service.getOrderDetail('ord_123456789');

      expect(detail.id).toBe('ord_123456789');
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

      await expect(service.getOrderDetail('unknown')).rejects.toMatchObject({
        code: OrderErrorCodes.NOT_FOUND.code,
      });
    });
  });

  describe('cancelOrder', () => {
    it('executes AdminCancelOrderCommand and returns updated detail', async () => {
      prisma.order.findUnique.mockResolvedValue({
        ...fakeOrderRow,
        status: OrderStatus.CANCELLED,
        cancelledAt: new Date('2026-10-18T11:00:00Z'),
      });

      const result = await service.cancelOrder('ord_123456789', {
        reason: 'Khách muốn đổi sang sản phẩm khác',
      });

      expect(commandBus.execute).toHaveBeenCalledWith(
        expect.any(AdminCancelOrderCommand),
      );
      expect(result.status).toBe(OrderStatus.CANCELLED);
    });
  });

  describe('shipOrder and deliverOrder', () => {
    it('shipOrder executes ShipOrderCommand and answers with the admin order detail', async () => {
      prisma.order.findUnique.mockResolvedValue({
        ...fakeOrderRow,
        status: OrderStatus.SHIPPING,
        shippedAt: new Date('2026-10-18T12:00:00Z'),
      });

      const result = await service.shipOrder('ord_123456789');

      expect(commandBus.execute).toHaveBeenCalledWith(
        expect.any(ShipOrderCommand),
      );
      expect(commandBus.execute.mock.calls[0][0]).toMatchObject({
        orderId: 'ord_123456789',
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

      const result = await service.deliverOrder('ord_123456789');

      expect(commandBus.execute).toHaveBeenCalledWith(
        expect.any(DeliverOrderCommand),
      );
      expect(result.status).toBe(OrderStatus.DELIVERED);
    });

    it('does not read the order when the command is refused', async () => {
      commandBus.execute.mockRejectedValue(new Error('not CONFIRMED'));

      await expect(service.shipOrder('ord_1')).rejects.toThrow('not CONFIRMED');
      expect(prisma.order.findUnique).not.toHaveBeenCalled();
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
      expect(csv).toContain('"ord_123456789"');
      expect(csv).toContain('"ord_1234"');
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
});
