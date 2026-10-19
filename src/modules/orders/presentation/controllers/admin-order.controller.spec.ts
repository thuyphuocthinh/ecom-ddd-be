import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AdminOrderController } from './admin-order.controller.js';
import { AdminOrderService } from '../../application/services/admin-order.service.js';
import { OrderStatus } from '../../domain/index.js';

describe('AdminOrderController', () => {
  let controller: AdminOrderController;
  let adminOrderService: {
    listOrders: ReturnType<typeof vi.fn>;
    getOrderCounts: ReturnType<typeof vi.fn>;
    getOrderDetail: ReturnType<typeof vi.fn>;
    cancelOrder: ReturnType<typeof vi.fn>;
    shipOrder: ReturnType<typeof vi.fn>;
    deliverOrder: ReturnType<typeof vi.fn>;
    exportOrdersCsv: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    adminOrderService = {
      listOrders: vi.fn(),
      getOrderCounts: vi.fn(),
      getOrderDetail: vi.fn(),
      cancelOrder: vi.fn(),
      shipOrder: vi.fn(),
      deliverOrder: vi.fn(),
      exportOrdersCsv: vi.fn(),
    };

    controller = new AdminOrderController(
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
    it('delegates to adminOrderService.shipOrder and returns the admin order detail', async () => {
      const detail = { id: 'ord_123', status: OrderStatus.SHIPPING };
      adminOrderService.shipOrder.mockResolvedValue(detail);

      const res = await controller.ship('ord_123');

      expect(adminOrderService.shipOrder).toHaveBeenCalledWith('ord_123');
      expect(res).toBe(detail);
    });
  });

  describe('deliver', () => {
    it('delegates to adminOrderService.deliverOrder and returns the admin order detail', async () => {
      const detail = { id: 'ord_123', status: OrderStatus.DELIVERED };
      adminOrderService.deliverOrder.mockResolvedValue(detail);

      const res = await controller.deliver('ord_123');

      expect(adminOrderService.deliverOrder).toHaveBeenCalledWith('ord_123');
      expect(res).toBe(detail);
    });
  });
});
