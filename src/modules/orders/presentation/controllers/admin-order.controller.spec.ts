import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CommandBus } from '@nestjs/cqrs';
import { AdminOrderController } from './admin-order.controller.js';
import { AdminOrderService } from '../../application/services/admin-order.service.js';
import { OrderStatus, PaymentMethod } from '../../domain/index.js';
import {
  DeliverOrderCommand,
  ShipOrderCommand,
} from '../../application/index.js';
import { OrderViewMapper } from '../mappers/order-view.mapper.js';

describe('AdminOrderController', () => {
  let controller: AdminOrderController;
  let commandBus: {
    execute: ReturnType<typeof vi.fn>;
  };
  let adminOrderService: {
    listOrders: ReturnType<typeof vi.fn>;
    getOrderCounts: ReturnType<typeof vi.fn>;
    getOrderDetail: ReturnType<typeof vi.fn>;
    cancelOrder: ReturnType<typeof vi.fn>;
    exportOrdersCsv: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    commandBus = {
      execute: vi.fn(),
    };
    adminOrderService = {
      listOrders: vi.fn(),
      getOrderCounts: vi.fn(),
      getOrderDetail: vi.fn(),
      cancelOrder: vi.fn(),
      exportOrdersCsv: vi.fn(),
    };

    controller = new AdminOrderController(
      commandBus as unknown as CommandBus,
      adminOrderService as unknown as AdminOrderService,
    );
  });

  describe('list', () => {
    it('delegates to adminOrderService.listOrders with query', async () => {
      const mockResult = {
        data: [],
        meta: {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 1,
          hasMore: false,
          totalCapped: false,
        },
      };
      adminOrderService.listOrders.mockResolvedValue(mockResult);

      const query = { page: 1, limit: 10, status: OrderStatus.CONFIRMED };
      const res = await controller.list(query);

      expect(adminOrderService.listOrders).toHaveBeenCalledWith(query);
      expect(res).toBe(mockResult);
    });
  });

  describe('counts', () => {
    it('delegates to adminOrderService.getOrderCounts', async () => {
      const mockCounts = { '': 10, CONFIRMED: 5, SHIPPING: 5 };
      adminOrderService.getOrderCounts.mockResolvedValue(mockCounts);

      const res = await controller.counts();

      expect(adminOrderService.getOrderCounts).toHaveBeenCalled();
      expect(res).toBe(mockCounts);
    });
  });

  describe('exportCsv', () => {
    it('calls exportOrdersCsv and sends CSV with proper attachment headers', async () => {
      const mockCsv = '\uFEFF"Mã đơn hàng"\r\n"ord_123"';
      adminOrderService.exportOrdersCsv.mockResolvedValue(mockCsv);

      const res = {
        setHeader: vi.fn(),
        send: vi.fn(),
      } as any;

      const query = { status: OrderStatus.CONFIRMED } as any;
      await controller.exportCsv(query, res);

      expect(adminOrderService.exportOrdersCsv).toHaveBeenCalledWith(query);
      expect(res.setHeader).toHaveBeenCalledWith(
        'Content-Type',
        'text/csv; charset=utf-8',
      );
      expect(res.setHeader).toHaveBeenCalledWith(
        'Content-Disposition',
        'attachment; filename="orders.csv"',
      );
      expect(res.send).toHaveBeenCalledWith(mockCsv);
    });
  });

  describe('get', () => {
    it('delegates to adminOrderService.getOrderDetail', async () => {
      const mockDetail = { id: 'ord_123' };
      adminOrderService.getOrderDetail.mockResolvedValue(mockDetail);

      const res = await controller.get('ord_123');

      expect(adminOrderService.getOrderDetail).toHaveBeenCalledWith('ord_123');
      expect(res).toBe(mockDetail);
    });
  });

  describe('cancel', () => {
    it('delegates to adminOrderService.cancelOrder with id and body', async () => {
      const mockCancelled = { id: 'ord_123', status: OrderStatus.CANCELLED };
      adminOrderService.cancelOrder.mockResolvedValue(mockCancelled);

      const body = { reason: 'Khách đổi ý' };
      const res = await controller.cancel('ord_123', body);

      expect(adminOrderService.cancelOrder).toHaveBeenCalledWith(
        'ord_123',
        body,
      );
      expect(res).toBe(mockCancelled);
    });
  });

  describe('ship', () => {
    it('executes ShipOrderCommand and maps with OrderViewMapper.toDetail', async () => {
      const fakeOrder = {
        id: 'ord_123',
        status: OrderStatus.SHIPPING,
        paymentMethod: PaymentMethod.COD,
        total: 100000,
        subtotal: 100000,
        discountAmount: 0,
        voucherCode: null,
        items: [],
        shippingAddress: {
          recipientName: 'A',
          phone: '0901',
          provinceCode: '01',
          provinceName: 'HN',
          wardCode: '01',
          wardName: 'W',
          street: 'S',
          label: null,
        },
        timeline: {
          confirmedAt: new Date(),
          shippedAt: new Date(),
          deliveredAt: null,
          cancelledAt: null,
          expiredAt: null,
        },
        expiresAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      commandBus.execute.mockResolvedValue(fakeOrder);
      const mapperSpy = vi.spyOn(OrderViewMapper, 'toDetail');

      await controller.ship('ord_123');

      expect(commandBus.execute).toHaveBeenCalledWith(
        expect.any(ShipOrderCommand),
      );
      expect(mapperSpy).toHaveBeenCalledWith(fakeOrder);
    });
  });

  describe('deliver', () => {
    it('executes DeliverOrderCommand and maps with OrderViewMapper.toDetail', async () => {
      const fakeOrder = {
        id: 'ord_123',
        status: OrderStatus.DELIVERED,
        paymentMethod: PaymentMethod.COD,
        total: 100000,
        subtotal: 100000,
        discountAmount: 0,
        voucherCode: null,
        items: [],
        shippingAddress: {
          recipientName: 'A',
          phone: '0901',
          provinceCode: '01',
          provinceName: 'HN',
          wardCode: '01',
          wardName: 'W',
          street: 'S',
          label: null,
        },
        timeline: {
          confirmedAt: new Date(),
          shippedAt: new Date(),
          deliveredAt: new Date(),
          cancelledAt: null,
          expiredAt: null,
        },
        expiresAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      commandBus.execute.mockResolvedValue(fakeOrder);
      const mapperSpy = vi.spyOn(OrderViewMapper, 'toDetail');

      await controller.deliver('ord_123');

      expect(commandBus.execute).toHaveBeenCalledWith(
        expect.any(DeliverOrderCommand),
      );
      expect(mapperSpy).toHaveBeenCalledWith(fakeOrder);
    });
  });
});
