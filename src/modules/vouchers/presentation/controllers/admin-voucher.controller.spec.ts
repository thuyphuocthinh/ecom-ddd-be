import { describe, it, expect, vi, beforeEach } from 'vitest';
import { VoucherType } from '@prisma/client';
import { VoucherStatus } from '../../domain/index.js';
import { AdminVoucherController } from './admin-voucher.controller.js';
import { AdminVoucherService } from '../../application/services/admin-voucher.service.js';

describe('AdminVoucherController', () => {
  let controller: AdminVoucherController;
  let adminVoucherService: {
    listVouchers: ReturnType<typeof vi.fn>;
    getVoucherKpis: ReturnType<typeof vi.fn>;
    getVoucherById: ReturnType<typeof vi.fn>;
    createVoucher: ReturnType<typeof vi.fn>;
    updateVoucher: ReturnType<typeof vi.fn>;
    updateVoucherStatus: ReturnType<typeof vi.fn>;
    deleteVoucher: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    adminVoucherService = {
      listVouchers: vi.fn(),
      getVoucherKpis: vi.fn(),
      getVoucherById: vi.fn(),
      createVoucher: vi.fn(),
      updateVoucher: vi.fn(),
      updateVoucherStatus: vi.fn(),
      deleteVoucher: vi.fn(),
    };

    controller = new AdminVoucherController(
      adminVoucherService as unknown as AdminVoucherService,
    );
  });

  describe('list', () => {
    it('delegates to adminVoucherService.listVouchers with query', async () => {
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
      adminVoucherService.listVouchers.mockResolvedValue(mockResult);

      const query = { page: 1, limit: 10, status: VoucherStatus.ACTIVE };
      const res = await controller.list(query);

      expect(adminVoucherService.listVouchers).toHaveBeenCalledWith(query);
      expect(res).toBe(mockResult);
    });
  });

  describe('kpis', () => {
    it('delegates to adminVoucherService.getVoucherKpis', async () => {
      const mockKpis = {
        activeCount: 5,
        totalUsedCount: 100,
        totalRevenueDriven: 20000000,
        totalDiscountAmount: 2000000,
      };
      adminVoucherService.getVoucherKpis.mockResolvedValue(mockKpis);

      const res = await controller.kpis();

      expect(adminVoucherService.getVoucherKpis).toHaveBeenCalled();
      expect(res).toBe(mockKpis);
    });
  });

  describe('get', () => {
    it('delegates to adminVoucherService.getVoucherById with id', async () => {
      const mockVoucher = { id: 'v_1', code: 'TEST' };
      adminVoucherService.getVoucherById.mockResolvedValue(mockVoucher);

      const res = await controller.get('v_1');

      expect(adminVoucherService.getVoucherById).toHaveBeenCalledWith('v_1');
      expect(res).toBe(mockVoucher);
    });
  });

  describe('create', () => {
    it('delegates to adminVoucherService.createVoucher with dto', async () => {
      const dto = {
        code: 'SALE50',
        name: 'Sale 50',
        type: VoucherType.PERCENTAGE,
        value: 10,
        totalLimit: 100,
        startsAt: '2026-10-01T00:00:00Z',
        endsAt: '2026-10-31T23:59:59Z',
      };
      const mockCreated = { id: 'v_new', code: 'SALE50' };
      adminVoucherService.createVoucher.mockResolvedValue(mockCreated);

      const res = await controller.create(dto);

      expect(adminVoucherService.createVoucher).toHaveBeenCalledWith(dto);
      expect(res).toBe(mockCreated);
    });
  });

  describe('update', () => {
    it('delegates to adminVoucherService.updateVoucher with id and dto', async () => {
      const dto = { name: 'New Name' };
      const mockUpdated = { id: 'v_1', name: 'New Name' };
      adminVoucherService.updateVoucher.mockResolvedValue(mockUpdated);

      const res = await controller.update('v_1', dto);

      expect(adminVoucherService.updateVoucher).toHaveBeenCalledWith(
        'v_1',
        dto,
      );
      expect(res).toBe(mockUpdated);
    });
  });

  describe('updateStatus', () => {
    it('delegates to adminVoucherService.updateVoucherStatus with id and active status', async () => {
      const mockUpdated = { id: 'v_1', status: 'DISABLED' };
      adminVoucherService.updateVoucherStatus.mockResolvedValue(mockUpdated);

      const res = await controller.updateStatus('v_1', { active: false });

      expect(adminVoucherService.updateVoucherStatus).toHaveBeenCalledWith(
        'v_1',
        false,
      );
      expect(res).toBe(mockUpdated);
    });
  });

  describe('delete', () => {
    it('delegates to adminVoucherService.deleteVoucher with id', async () => {
      adminVoucherService.deleteVoucher.mockResolvedValue(undefined);

      await controller.delete('v_1');

      expect(adminVoucherService.deleteVoucher).toHaveBeenCalledWith('v_1');
    });
  });
});
