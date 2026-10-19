import { describe, it, expect } from 'vitest';
import { VoucherType } from '../voucher-type.js';
import {
  findVoucherRuleViolation,
  type VoucherRules,
} from './voucher-rules.js';

const valid: VoucherRules = {
  type: VoucherType.FIXED_AMOUNT,
  value: 20_000,
  maxDiscount: null,
  minOrderValue: 100_000,
  totalLimit: 100,
  perUserLimit: 1,
  startsAt: new Date('2026-10-01T00:00:00Z'),
  endsAt: new Date('2026-10-31T00:00:00Z'),
};

describe('findVoucherRuleViolation', () => {
  it('accepts a fixed-amount voucher', () => {
    expect(findVoucherRuleViolation(valid)).toBeNull();
  });

  it('accepts a percentage voucher with a cap', () => {
    expect(
      findVoucherRuleViolation({
        ...valid,
        type: VoucherType.PERCENTAGE,
        value: 15,
        maxDiscount: 50_000,
      }),
    ).toBeNull();
  });

  it.each([
    ['a value of 0', { value: 0 }],
    ['a percentage above 100', { type: VoucherType.PERCENTAGE, value: 150 }],
    [
      'a percentage that is not a whole number',
      { type: VoucherType.PERCENTAGE, value: 10.5 },
    ],
    ['a cap on a fixed-amount voucher', { maxDiscount: 1000 }],
    [
      'a cap of 0 on a percentage voucher',
      { type: VoucherType.PERCENTAGE, value: 10, maxDiscount: 0 },
    ],
    ['a negative minimum order value', { minOrderValue: -1 }],
    ['a total limit of 0', { totalLimit: 0 }],
    ['a per-user limit of 0', { perUserLimit: 0 }],
    ['a per-user limit above the total', { totalLimit: 2, perUserLimit: 3 }],
    ['an end that is not a date', { endsAt: new Date('abc') }],
    ['a start that is not a date', { startsAt: new Date('abc') }],
    ['an end before the start', { endsAt: new Date('2026-09-01T00:00:00Z') }],
    ['an end equal to the start', { endsAt: new Date('2026-10-01T00:00:00Z') }],
  ])('refuses %s', (_name, change) => {
    expect(findVoucherRuleViolation({ ...valid, ...change })).toEqual(
      expect.any(String),
    );
  });
});
