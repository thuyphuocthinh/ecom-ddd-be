import { VoucherErrorCodes } from '@/core/index.js';
import { VoucherDomainException } from '../exceptions/voucher.exception.js';
import { calculateDiscount } from '../services/discount.js';
import { VoucherType } from '../voucher-type.js';

/** Why a voucher cannot be used right now (VOU-002). */
export type VoucherNotActiveReason = 'DISABLED' | 'NOT_STARTED' | 'ENDED';

/** Why a voucher does not fit this cart (VOU-003). */
export type VoucherNotApplicableReason = 'BELOW_MINIMUM' | 'NO_DISCOUNT';

export type VoucherEvaluation =
  | { usable: true; discountAmount: number }
  | { usable: false; error: 'NOT_ACTIVE'; reason: VoucherNotActiveReason }
  | {
      usable: false;
      error: 'NOT_APPLICABLE';
      reason: VoucherNotApplicableReason;
      minOrderValue: number;
    };

const toCents = (amount: number): number => Math.round(amount * 100);

/** The rules of one discount code. How many uses are left is NOT here: Redis and the orders know. */
export class Voucher {
  private constructor(
    public readonly id: string,
    public readonly code: string,
    public readonly name: string,
    public readonly type: VoucherType,
    public readonly value: number,
    public readonly maxDiscount: number | null,
    public readonly minOrderValue: number,
    public readonly totalLimit: number,
    public readonly perUserLimit: number,
    public readonly startsAt: Date,
    public readonly endsAt: Date,
    public readonly active: boolean,
  ) {}

  /** Rebuilds a voucher read from the database (nothing is checked again). */
  static restore(data: {
    id: string;
    code: string;
    name: string;
    type: VoucherType;
    value: number;
    maxDiscount: number | null;
    minOrderValue: number;
    totalLimit: number;
    perUserLimit: number;
    startsAt: Date;
    endsAt: Date;
    active: boolean;
  }): Voucher {
    return new Voucher(
      data.id,
      data.code,
      data.name,
      data.type,
      data.value,
      data.maxDiscount,
      data.minOrderValue,
      data.totalLimit,
      data.perUserLimit,
      data.startsAt,
      data.endsAt,
      data.active,
    );
  }

  /** What a customer typed, made comparable with the stored code: no spaces at the ends, upper case. */
  static normalizeCode(raw: string): string {
    return raw.trim().toUpperCase();
  }

  /**
   * Checks the voucher against a cart worth `subtotal` at `now`. The first problem found is the one
   * reported, in this order: switched off, not started, ended, goods below the minimum, nothing to
   * take off. Does not look at how many uses are left (that is Redis's job).
   */
  evaluate(now: Date, subtotal: number): VoucherEvaluation {
    const notActive = this.reasonNotActive(now);
    if (notActive)
      return { usable: false, error: 'NOT_ACTIVE', reason: notActive };

    if (toCents(subtotal) < toCents(this.minOrderValue)) {
      return {
        usable: false,
        error: 'NOT_APPLICABLE',
        reason: 'BELOW_MINIMUM',
        minOrderValue: this.minOrderValue,
      };
    }

    const discountAmount = this.discountFor(subtotal);
    if (discountAmount <= 0) {
      return {
        usable: false,
        error: 'NOT_APPLICABLE',
        reason: 'NO_DISCOUNT',
        minOrderValue: this.minOrderValue,
      };
    }
    return { usable: true, discountAmount };
  }

  /** Like `evaluate`, but throws VOU-002 or VOU-003 when the voucher cannot be used. */
  assertUsable(now: Date, subtotal: number): number {
    const result = this.evaluate(now, subtotal);
    if (result.usable) return result.discountAmount;
    if (result.error === 'NOT_ACTIVE') {
      throw new VoucherDomainException(VoucherErrorCodes.NOT_ACTIVE, {
        reason: result.reason,
      });
    }
    throw new VoucherDomainException(VoucherErrorCodes.NOT_APPLICABLE, {
      reason: result.reason,
      minOrderValue: result.minOrderValue,
    });
  }

  /** How much this voucher takes off goods worth `subtotal` (0 when nothing). */
  discountFor(subtotal: number): number {
    return calculateDiscount(
      {
        type: this.type,
        value: this.value,
        maxDiscount: this.maxDiscount,
      },
      subtotal,
    );
  }

  private reasonNotActive(now: Date): VoucherNotActiveReason | null {
    if (!this.active) return 'DISABLED';
    if (now.getTime() < this.startsAt.getTime()) return 'NOT_STARTED';
    if (now.getTime() >= this.endsAt.getTime()) return 'ENDED';
    return null;
  }
}
