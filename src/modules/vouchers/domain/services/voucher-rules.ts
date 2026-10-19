import type { VoucherType } from '../voucher-type.js';

// Written as a plain string so the Prisma enum and the domain enum both fit `type`
const PERCENTAGE = 'PERCENTAGE';

/** The numbers and dates that decide how a voucher behaves, as an admin sets them. */
export interface VoucherRules {
  type: `${VoucherType}`;
  value: number;
  maxDiscount: number | null;
  minOrderValue: number;
  totalLimit: number;
  perUserLimit: number;
  startsAt: Date;
  endsAt: Date;
}

/**
 * The first rule these settings break, as a sentence an admin can act on, or null when they are
 * fine. The same rules are enforced by CHECK constraints on the Voucher table; checking them here
 * first turns a database error into a clear answer.
 *
 * Example: a PERCENTAGE voucher with value 150 is refused ("a percentage must be a whole number
 * from 1 to 100"), and so is a FIXED_AMOUNT voucher that has a maxDiscount (a cap only makes
 * sense for a percentage).
 */
export function findVoucherRuleViolation(rules: VoucherRules): string | null {
  if (!(rules.value > 0)) {
    return 'The discount value must be greater than 0';
  }
  if (rules.type === PERCENTAGE) {
    if (!Number.isInteger(rules.value) || rules.value > 100) {
      return 'A percentage must be a whole number from 1 to 100';
    }
  }
  if (rules.maxDiscount !== null) {
    if (rules.type !== PERCENTAGE) {
      return 'A maximum discount can only be set on a PERCENTAGE voucher';
    }
    if (!(rules.maxDiscount > 0)) {
      return 'The maximum discount must be greater than 0';
    }
  }
  if (rules.minOrderValue < 0) {
    return 'The minimum order value cannot be negative';
  }
  if (rules.totalLimit < 1) {
    return 'The total limit must be at least 1';
  }
  if (rules.perUserLimit < 1) {
    return 'The per-user limit must be at least 1';
  }
  if (rules.perUserLimit > rules.totalLimit) {
    return 'The per-user limit cannot be more than the total limit';
  }
  if (
    Number.isNaN(rules.startsAt.getTime()) ||
    Number.isNaN(rules.endsAt.getTime())
  ) {
    return 'The start and end must be valid dates';
  }
  if (rules.endsAt <= rules.startsAt) {
    return 'The end must be after the start';
  }
  return null;
}
