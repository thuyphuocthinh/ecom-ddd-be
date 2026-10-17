import { describe, it, expect } from 'vitest';
import { VoucherErrorCodes } from '@/core/index.js';
import { Voucher, VoucherDomainException, VoucherType } from '../index.js';

const STARTS = new Date('2026-10-01T00:00:00.000Z');
const ENDS = new Date('2026-11-01T00:00:00.000Z');
const NOW = new Date('2026-10-17T00:00:00.000Z');

const voucher = (
  overrides: Partial<Parameters<typeof Voucher.restore>[0]> = {},
) =>
  Voucher.restore({
    id: 'v1',
    code: 'GIAM50K',
    name: 'Giảm 50 nghìn',
    type: VoucherType.FIXED_AMOUNT,
    value: 50_000,
    maxDiscount: null,
    minOrderValue: 200_000,
    totalLimit: 100,
    perUserLimit: 1,
    startsAt: STARTS,
    endsAt: ENDS,
    active: true,
    ...overrides,
  });

describe('Voucher', () => {
  describe('normalizeCode', () => {
    it('trims the spaces at the ends and makes the code upper case', () => {
      expect(Voucher.normalizeCode('  giam50k ')).toBe('GIAM50K');
      expect(Voucher.normalizeCode('Sale-10_x')).toBe('SALE-10_X');
    });
  });

  describe('evaluate: a voucher that can be used', () => {
    it('gives the discount for goods that reach the minimum', () => {
      expect(voucher().evaluate(NOW, 320_000)).toEqual({
        usable: true,
        discountAmount: 50_000,
      });
    });

    it('accepts goods worth exactly the minimum', () => {
      expect(voucher().evaluate(NOW, 200_000)).toMatchObject({ usable: true });
    });

    it('is usable from the very moment it starts, up to but not including the moment it ends', () => {
      expect(voucher().evaluate(STARTS, 320_000)).toMatchObject({
        usable: true,
      });
      expect(
        voucher().evaluate(new Date(ENDS.getTime() - 1), 320_000),
      ).toMatchObject({ usable: true });
      expect(voucher().evaluate(ENDS, 320_000)).toMatchObject({
        usable: false,
        reason: 'ENDED',
      });
    });
  });

  describe('evaluate: why a voucher cannot be used (AC-3)', () => {
    it('reports a switched-off voucher as DISABLED', () => {
      expect(voucher({ active: false }).evaluate(NOW, 320_000)).toEqual({
        usable: false,
        error: 'NOT_ACTIVE',
        reason: 'DISABLED',
      });
    });

    it('reports a voucher that has not started as NOT_STARTED', () => {
      expect(
        voucher().evaluate(new Date(STARTS.getTime() - 1), 320_000),
      ).toEqual({ usable: false, error: 'NOT_ACTIVE', reason: 'NOT_STARTED' });
    });

    it('reports a voucher that has ended as ENDED', () => {
      expect(
        voucher().evaluate(new Date('2026-12-01T00:00:00.000Z'), 320_000),
      ).toEqual({ usable: false, error: 'NOT_ACTIVE', reason: 'ENDED' });
    });

    it('reports goods below the minimum as BELOW_MINIMUM, with the minimum', () => {
      expect(voucher().evaluate(NOW, 199_999.99)).toEqual({
        usable: false,
        error: 'NOT_APPLICABLE',
        reason: 'BELOW_MINIMUM',
        minOrderValue: 200_000,
      });
    });

    it('reports a discount that comes to nothing as NO_DISCOUNT', () => {
      // No minimum, goods worth the least a customer may pay: nothing can be taken off
      expect(voucher({ minOrderValue: 0 }).evaluate(NOW, 1_000)).toMatchObject({
        usable: false,
        error: 'NOT_APPLICABLE',
        reason: 'NO_DISCOUNT',
      });
      expect(
        voucher({
          type: VoucherType.PERCENTAGE,
          value: 1,
          minOrderValue: 0,
        }).evaluate(NOW, 99),
      ).toMatchObject({ usable: false, reason: 'NO_DISCOUNT' });
    });
  });

  describe('evaluate: the order of the checks', () => {
    it('reports DISABLED before NOT_STARTED, ENDED or the minimum', () => {
      const v = voucher({ active: false });
      expect(v.evaluate(new Date('2027-01-01T00:00:00.000Z'), 1)).toMatchObject(
        { reason: 'DISABLED' },
      );
    });

    it('reports ENDED before the minimum', () => {
      expect(
        voucher().evaluate(new Date('2027-01-01T00:00:00.000Z'), 1),
      ).toMatchObject({ reason: 'ENDED' });
    });

    it('reports the minimum before "no discount"', () => {
      expect(voucher().evaluate(NOW, 1_000)).toMatchObject({
        reason: 'BELOW_MINIMUM',
      });
    });
  });

  describe('assertUsable', () => {
    it('returns the discount when the voucher can be used', () => {
      expect(voucher().assertUsable(NOW, 320_000)).toBe(50_000);
    });

    it('throws VOU-002 with the reason for a voucher that cannot be used now', () => {
      let caught: unknown;
      try {
        voucher({ active: false }).assertUsable(NOW, 320_000);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(VoucherDomainException);
      expect(caught).toMatchObject({
        code: VoucherErrorCodes.NOT_ACTIVE.code,
        status: 409,
        details: { reason: 'DISABLED' },
      });
    });

    it('throws VOU-003 with the reason and the minimum for a cart that does not fit', () => {
      let caught: unknown;
      try {
        voucher().assertUsable(NOW, 100_000);
      } catch (error) {
        caught = error;
      }
      expect(caught).toMatchObject({
        code: VoucherErrorCodes.NOT_APPLICABLE.code,
        status: 409,
        details: { reason: 'BELOW_MINIMUM', minOrderValue: 200_000 },
      });
    });
  });

  describe('discountFor', () => {
    it('uses the rule of the voucher (percentage with a cap)', () => {
      const v = voucher({
        type: VoucherType.PERCENTAGE,
        value: 10,
        maxDiscount: 100_000,
        minOrderValue: 0,
      });
      expect(v.discountFor(320_000)).toBe(32_000);
      expect(v.discountFor(2_000_000)).toBe(100_000);
    });
  });
});
