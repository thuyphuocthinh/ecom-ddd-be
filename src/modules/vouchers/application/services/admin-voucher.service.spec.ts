import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Prisma, VoucherType } from '@prisma/client';
import { PrismaService, VoucherErrorCodes } from '@/core/index.js';
import { VoucherStatus } from '../../domain/index.js';
import { AdminVoucherService } from './admin-voucher.service.js';

describe('AdminVoucherService', () => {
  let service: AdminVoucherService;
  let prisma: {
    voucher: {
      findMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    order: {
      count: ReturnType<typeof vi.fn>;
      aggregate: ReturnType<typeof vi.fn>;
    };
  };

  const now = new Date();
  const fakeVoucherRow = {
    id: 'vouch_123',
    code: 'GIAM20K',
    name: 'Giảm 20.000đ cho đơn từ 100k',
    type: VoucherType.FIXED_AMOUNT,
    value: new Prisma.Decimal('20000.00'),
    maxDiscount: null,
    minOrderValue: new Prisma.Decimal('100000.00'),
    totalLimit: 100,
    perUserLimit: 1,
    startsAt: new Date(now.getTime() - 86400000), // yesterday
    endsAt: new Date(now.getTime() + 86400000), // tomorrow
    active: true,
    createdAt: new Date('2026-10-01T00:00:00Z'),
    updatedAt: new Date('2026-10-01T00:00:00Z'),
    _count: {
      orders: 15,
    },
  };

  beforeEach(() => {
    prisma = {
      voucher: {
        findMany: vi.fn(),
        count: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      order: {
        count: vi.fn(),
        aggregate: vi.fn(),
      },
    };

    service = new AdminVoucherService(prisma as unknown as PrismaService);
  });

  describe('listVouchers', () => {
    it('returns numbered paginated vouchers with derived status and numerical amounts', async () => {
      prisma.voucher.findMany.mockResolvedValue([fakeVoucherRow]);
      prisma.voucher.count.mockResolvedValue(1);

      const result = await service.listVouchers({ page: 1, limit: 10 });

      expect(result.data).toHaveLength(1);
      const v = result.data[0];
      expect(v.id).toBe('vouch_123');
      expect(v.code).toBe('GIAM20K');
      expect(v.discountValue).toBe(20000);
      expect(typeof v.discountValue).toBe('number');
      expect(v.minOrderValue).toBe(100000);
      expect(v.usedCount).toBe(15);
      expect(v.status).toBe('ACTIVE');

      expect(result.meta).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasMore: false,
        totalCapped: false,
      });

      expect(prisma.voucher.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
      );
    });

    it('throws BadRequestException when page exceeds NUMBERED_MAX_PAGE (deep offset defense)', async () => {
      await expect(
        service.listVouchers({ page: 101, limit: 10 }),
      ).rejects.toThrow();
    });

    it('caps total at 1000 and sets totalCapped to true when count > 1000', async () => {
      prisma.voucher.findMany.mockResolvedValue([fakeVoucherRow]);
      prisma.voucher.count.mockResolvedValue(5000);

      const result = await service.listVouchers({ page: 1, limit: 10 });
      expect(result.meta.total).toBe(1000);
      expect(result.meta.totalCapped).toBe(true);
      expect(result.meta.totalPages).toBe(100);
    });

    it('filters by status and derives status correctly', async () => {
      const disabledVoucher = { ...fakeVoucherRow, id: 'v_dis', active: false };

      prisma.voucher.findMany.mockResolvedValue([disabledVoucher]);
      prisma.voucher.count.mockResolvedValue(1);

      const disabledResult = await service.listVouchers({
        page: 1,
        limit: 10,
        status: VoucherStatus.DISABLED,
      });

      expect(prisma.voucher.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ active: false }),
        }),
      );
      expect(disabledResult.data).toHaveLength(1);
      expect(disabledResult.data[0].id).toBe('v_dis');
      expect(disabledResult.data[0].status).toBe(VoucherStatus.DISABLED);
    });
  });

  describe('getVoucherKpis', () => {
    it('aggregates active voucher count, used count, revenue driven, and discount amount', async () => {
      prisma.voucher.count.mockResolvedValue(1);
      prisma.order.aggregate.mockResolvedValue({
        _count: { id: 25 },
        _sum: {
          total: 5000000,
          discountAmount: 500000,
        },
      });

      const kpis = await service.getVoucherKpis();

      expect(kpis.activeCount).toBe(1);
      expect(kpis.totalUsedCount).toBe(25);
      expect(kpis.totalRevenueDriven).toBe(5000000);
      expect(kpis.totalDiscountAmount).toBe(500000);
    });
  });

  describe('createVoucher', () => {
    it('creates a new voucher when code is unique', async () => {
      prisma.voucher.findUnique.mockResolvedValue(null);
      prisma.voucher.create.mockResolvedValue({
        ...fakeVoucherRow,
        code: 'SALE50',
      });

      const result = await service.createVoucher({
        code: 'SALE50',
        name: 'Giảm 50k',
        type: VoucherType.FIXED_AMOUNT,
        value: 50000,
        totalLimit: 50,
        startsAt: '2026-10-01T00:00:00Z',
        endsAt: '2026-10-31T23:59:59Z',
      });

      expect(prisma.voucher.create).toHaveBeenCalled();
      expect(result.code).toBe('SALE50');
    });

    it('throws VoucherDomainException when code already exists', async () => {
      prisma.voucher.findUnique.mockResolvedValue(fakeVoucherRow);

      await expect(
        service.createVoucher({
          code: 'GIAM20K',
          name: 'Giảm 20k',
          type: VoucherType.FIXED_AMOUNT,
          value: 20000,
          totalLimit: 100,
          startsAt: '2026-10-01T00:00:00Z',
          endsAt: '2026-10-31T23:59:59Z',
        }),
      ).rejects.toMatchObject({
        code: VoucherErrorCodes.CODE_ALREADY_EXISTS.code,
      });
    });
  });

  describe('createVoucher with settings the database would refuse', () => {
    const base = {
      code: 'BAD',
      name: 'Bad',
      type: VoucherType.FIXED_AMOUNT,
      value: 50000,
      totalLimit: 50,
      startsAt: '2026-10-01T00:00:00Z',
      endsAt: '2026-10-31T23:59:59Z',
    };

    it.each([
      ['a percentage above 100', { type: VoucherType.PERCENTAGE, value: 150 }],
      ['a cap on a fixed-amount voucher', { maxDiscount: 1000 }],
      ['a per-user limit above the total', { perUserLimit: 51 }],
      ['an end before the start', { endsAt: '2026-09-01T00:00:00Z' }],
      ['an end that is not a date', { endsAt: 'abc' }],
    ])('answers 400 (not a database error) for %s', async (_name, change) => {
      await expect(
        service.createVoucher({ ...base, ...change }),
      ).rejects.toMatchObject({ code: VoucherErrorCodes.INVALID_RULES.code });
      expect(prisma.voucher.create).not.toHaveBeenCalled();
    });

    it('answers "code already exists" when the unique index stops a concurrent twin', async () => {
      prisma.voucher.findUnique.mockResolvedValue(null);
      prisma.voucher.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('duplicate', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );

      await expect(service.createVoucher(base)).rejects.toMatchObject({
        code: VoucherErrorCodes.CODE_ALREADY_EXISTS.code,
      });
    });
  });

  describe('updateVoucher', () => {
    it('checks the voucher as it will be after the change', async () => {
      // Stored: FIXED_AMOUNT. Changing only the type to PERCENTAGE leaves value 20000 (above 100).
      prisma.voucher.findUnique.mockResolvedValue(fakeVoucherRow);

      await expect(
        service.updateVoucher('vouch_123', { type: VoucherType.PERCENTAGE }),
      ).rejects.toMatchObject({ code: VoucherErrorCodes.INVALID_RULES.code });
      expect(prisma.voucher.update).not.toHaveBeenCalled();
    });

    it('refuses a start that moves past the stored end', async () => {
      prisma.voucher.findUnique.mockResolvedValue(fakeVoucherRow);

      await expect(
        service.updateVoucher('vouch_123', {
          startsAt: new Date(now.getTime() + 10 * 86400000).toISOString(),
        }),
      ).rejects.toMatchObject({ code: VoucherErrorCodes.INVALID_RULES.code });
    });

    it('saves a valid change and removes the cap when maxDiscount is null', async () => {
      prisma.voucher.findUnique.mockResolvedValue({
        ...fakeVoucherRow,
        type: VoucherType.PERCENTAGE,
        value: new Prisma.Decimal('10'),
        maxDiscount: new Prisma.Decimal('50000'),
      });
      prisma.voucher.update.mockResolvedValue(fakeVoucherRow);

      await service.updateVoucher('vouch_123', { maxDiscount: null });

      expect(prisma.voucher.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ maxDiscount: null }),
        }),
      );
    });

    it('throws not found for an unknown voucher', async () => {
      prisma.voucher.findUnique.mockResolvedValue(null);

      await expect(
        service.updateVoucher('unknown', { name: 'x' }),
      ).rejects.toMatchObject({ code: VoucherErrorCodes.NOT_FOUND.code });
    });
  });

  describe('deleteVoucher', () => {
    it('answers "has orders" when an order takes the voucher during the delete', async () => {
      prisma.voucher.findUnique.mockResolvedValue(fakeVoucherRow);
      prisma.order.count.mockResolvedValue(0);
      prisma.voucher.delete.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('fk', {
          code: 'P2003',
          clientVersion: 'test',
        }),
      );

      await expect(service.deleteVoucher('vouch_123')).rejects.toMatchObject({
        code: VoucherErrorCodes.HAS_ORDERS.code,
      });
    });

    it('deletes voucher if never used in orders', async () => {
      prisma.voucher.findUnique.mockResolvedValue(fakeVoucherRow);
      prisma.order.count.mockResolvedValue(0);

      await service.deleteVoucher('vouch_123');

      expect(prisma.voucher.delete).toHaveBeenCalledWith({
        where: { id: 'vouch_123' },
      });
    });

    it('throws VoucherDomainException if voucher has already been used in orders', async () => {
      prisma.voucher.findUnique.mockResolvedValue(fakeVoucherRow);
      prisma.order.count.mockResolvedValue(5);

      await expect(service.deleteVoucher('vouch_123')).rejects.toMatchObject({
        code: VoucherErrorCodes.HAS_ORDERS.code,
      });
    });

    it('throws VoucherDomainException if voucher not found', async () => {
      prisma.voucher.findUnique.mockResolvedValue(null);

      await expect(service.deleteVoucher('unknown')).rejects.toMatchObject({
        code: VoucherErrorCodes.NOT_FOUND.code,
      });
    });
  });
});
