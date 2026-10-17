import { describe, it, expect } from 'vitest';
import { MIN_PAYABLE_TOTAL, VoucherType, calculateDiscount } from '../index.js';

const fixed = (value: number) => ({
  type: VoucherType.FIXED_AMOUNT,
  value,
  maxDiscount: null,
});
const percent = (value: number, maxDiscount: number | null = null) => ({
  type: VoucherType.PERCENTAGE,
  value,
  maxDiscount,
});

describe('calculateDiscount', () => {
  describe('the examples of the spec (AC-1)', () => {
    it('FIXED_AMOUNT 50.000 on 320.000 takes 50.000 off', () => {
      expect(calculateDiscount(fixed(50_000), 320_000)).toBe(50_000);
    });

    it('PERCENTAGE 10% (cap 100.000) on 320.000 takes 32.000 off', () => {
      expect(calculateDiscount(percent(10, 100_000), 320_000)).toBe(32_000);
    });

    it('PERCENTAGE 10% (cap 100.000) on 2.000.000 is cut to the cap', () => {
      expect(calculateDiscount(percent(10, 100_000), 2_000_000)).toBe(100_000);
    });

    it('PERCENTAGE 15% on 99.999 rounds down to whole dong (14.999, not 15.000)', () => {
      expect(calculateDiscount(percent(15), 99_999)).toBe(14_999);
    });

    it('FIXED_AMOUNT 50.000 on 40.000 leaves MIN_PAYABLE_TOTAL to pay', () => {
      expect(MIN_PAYABLE_TOTAL).toBe(1000);
      expect(calculateDiscount(fixed(50_000), 40_000)).toBe(39_000);
    });
  });

  describe('percentages', () => {
    it('100% still leaves MIN_PAYABLE_TOTAL to pay', () => {
      expect(calculateDiscount(percent(100), 200_000)).toBe(199_000);
    });

    it('works with money that has hundredths, rounding the discount down to whole dong', () => {
      // 10% of 199000.50 is 19900.05
      expect(calculateDiscount(percent(10), 199_000.5)).toBe(19_900);
    });

    it('a cap above the computed discount does not raise it', () => {
      expect(calculateDiscount(percent(10, 500_000), 320_000)).toBe(32_000);
    });

    it('a small percentage of a small amount can come to 0', () => {
      // 1% of 99 dong is 0.99 dong: rounded down to nothing
      expect(calculateDiscount(percent(1), 99)).toBe(0);
    });

    it('does not lose a dong to floating point on exact amounts', () => {
      // 29% of 100.000 is exactly 29.000; 0.29 * 100000 is 28999.999999999996 in floating point
      expect(calculateDiscount(percent(29), 100_000)).toBe(29_000);
      expect(calculateDiscount(percent(7), 1_000_000)).toBe(70_000);
    });
  });

  describe('the floor on what the customer pays', () => {
    it('is 0 when the goods are worth exactly MIN_PAYABLE_TOTAL', () => {
      expect(calculateDiscount(fixed(50_000), MIN_PAYABLE_TOTAL)).toBe(0);
    });

    it('is 0, never negative, when the goods are worth less than MIN_PAYABLE_TOTAL', () => {
      expect(calculateDiscount(fixed(50_000), 500)).toBe(0);
      expect(calculateDiscount(percent(50), 0)).toBe(0);
    });

    it('leaves the discount alone when the customer still pays more than the minimum', () => {
      expect(calculateDiscount(fixed(50_000), 51_000)).toBe(50_000);
      expect(calculateDiscount(fixed(50_000), 50_999)).toBe(49_999);
    });
  });

  it('the total to pay is the goods minus the discount, exact to the hundredth', () => {
    const subtotal = 199_000.5 * 3; // 597001.5
    const discount = calculateDiscount(fixed(50_000.25), subtotal);
    expect(discount).toBe(50_000.25);
    expect(Math.round((subtotal - discount) * 100)).toBe(54_700_125);
  });
});
