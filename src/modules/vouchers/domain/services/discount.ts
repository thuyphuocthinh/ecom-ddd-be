import { VoucherType } from '../voucher-type.js';

/**
 * The least a customer still pays after a voucher, in dong. A payment of 0 is not accepted by the
 * payment module, so the discount is cut to leave at least this much.
 */
export const MIN_PAYABLE_TOTAL = 1000;

// Money is worked out in hundredths, as whole numbers, so there is no rounding error
const toCents = (amount: number): number => Math.round(amount * 100);
const fromCents = (cents: number): number => cents / 100;

export interface DiscountRule {
  type: VoucherType;
  /** The amount (FIXED_AMOUNT) or the whole percent from 1 to 100 (PERCENTAGE). */
  value: number;
  /** The most a PERCENTAGE voucher takes off; null means no cap. */
  maxDiscount: number | null;
}

/**
 * How much a voucher takes off the goods (`subtotal`, before any discount), in dong. Steps, in order:
 *
 *  1. FIXED_AMOUNT takes `value`. PERCENTAGE takes `value` percent, rounded DOWN to a whole dong,
 *     and never more than `maxDiscount` when that is set.
 *  2. Never so much that the customer pays less than MIN_PAYABLE_TOTAL.
 *
 * The result can be 0 (the goods are worth too little for this voucher to take anything off); the
 * caller decides what that means. It is never negative.
 */
export function calculateDiscount(
  rule: DiscountRule,
  subtotal: number,
): number {
  const subtotalCents = toCents(subtotal);

  let discountCents: number;
  if (rule.type === VoucherType.PERCENTAGE) {
    // value percent of the goods, in whole dong: floor(subtotal * value / 100)
    const wholeDong = Math.floor((subtotalCents * rule.value) / 10_000);
    discountCents = wholeDong * 100;
    if (rule.maxDiscount !== null) {
      discountCents = Math.min(discountCents, toCents(rule.maxDiscount));
    }
  } else {
    discountCents = toCents(rule.value);
  }

  const mostAllowedCents = subtotalCents - toCents(MIN_PAYABLE_TOTAL);
  return fromCents(Math.max(0, Math.min(discountCents, mostAllowedCents)));
}
