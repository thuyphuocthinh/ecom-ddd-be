import { IQueryHandler, QueryBus, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { GetCartQuery } from '../../../cart/application/index.js';
import type { CartView } from '../../../cart/domain/index.js';
import type { IVoucherRepository, VoucherType } from '../../domain/index.js';
import { VoucherUsageReader } from '../services/voucher-usage-reader.service.js';
import { ListVouchersQuery } from './list-vouchers.query.js';

/** The most vouchers one list returns. */
export const MAX_LISTED_VOUCHERS = 50;

export type VoucherUnusableReason =
  'BELOW_MINIMUM' | 'NO_DISCOUNT' | 'USED_UP' | 'USER_LIMIT_REACHED';

export interface VoucherListItem {
  code: string;
  name: string;
  discountType: VoucherType;
  value: number;
  maxDiscount: number | null;
  minOrderValue: number;
  endsAt: Date;
  /** Whether the user can use it on their cart as it is now. */
  usable: boolean;
  /** Why not (null when usable). */
  reason: VoucherUnusableReason | null;
  /** What it would take off the cart (null when not usable). */
  discountAmount: number | null;
}

/**
 * The list a customer picks a code from. Vouchers that are not running (switched off, not started,
 * ended) are not listed at all; the running ones are, with the usable ones marked and the others
 * given the reason, so the page can grey them out. The counters of the whole list are read in one
 * round trip to Redis (not one call per voucher). Takes no use and changes nothing.
 */
@QueryHandler(ListVouchersQuery)
export class ListVouchersHandler implements IQueryHandler<
  ListVouchersQuery,
  VoucherListItem[]
> {
  constructor(
    @Inject('IVoucherRepository') private readonly repo: IVoucherRepository,
    private readonly queryBus: QueryBus,
    private readonly usage: VoucherUsageReader,
  ) {}

  async execute({ userId }: ListVouchersQuery): Promise<VoucherListItem[]> {
    const cart = await this.queryBus.execute<GetCartQuery, CartView>(
      new GetCartQuery(userId),
    );
    const cartIsEmpty = cart.lineCount === 0;

    const now = await this.repo.databaseNow();
    const vouchers = await this.repo.listRunning(now, MAX_LISTED_VOUCHERS);
    if (vouchers.length === 0) return [];

    const counters = await this.usage.read(
      userId,
      vouchers.map((voucher) => voucher.id),
    );

    return vouchers.map((voucher): VoucherListItem => {
      const item = {
        code: voucher.code,
        name: voucher.name,
        discountType: voucher.type,
        value: voucher.value,
        maxDiscount: voucher.maxDiscount,
        minOrderValue: voucher.minOrderValue,
        endsAt: voucher.endsAt,
      };
      const unusable = (reason: VoucherUnusableReason): VoucherListItem => ({
        ...item,
        usable: false,
        reason,
        discountAmount: null,
      });

      // An empty cart fits no voucher, even one with no minimum
      if (cartIsEmpty) return unusable('BELOW_MINIMUM');

      const result = voucher.evaluate(now, cart.subtotal);
      if (!result.usable) {
        return unusable(
          result.reason === 'NO_DISCOUNT' ? 'NO_DISCOUNT' : 'BELOW_MINIMUM',
        );
      }
      const used = counters.get(voucher.id);
      if (used && used.used >= voucher.totalLimit) return unusable('USED_UP');
      if (used && used.usedByUser >= voucher.perUserLimit) {
        return unusable('USER_LIMIT_REACHED');
      }
      return {
        ...item,
        usable: true,
        reason: null,
        discountAmount: result.discountAmount,
      };
    });
  }
}
