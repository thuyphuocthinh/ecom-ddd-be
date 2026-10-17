import { IQueryHandler, QueryBus, QueryHandler } from '@nestjs/cqrs';
import { OrderErrorCodes } from '@/core/index.js';
import { GetCartQuery } from '../../../cart/application/index.js';
import type { CartView } from '../../../cart/domain/index.js';
import {
  VoucherDomainException,
  type VoucherType,
} from '../../domain/index.js';
import type { CheckedVoucher } from '../services/voucher-checker.service.js';
import { CheckVoucherQuery } from './check-voucher.query.js';
import { PreviewVoucherQuery } from './preview-voucher.query.js';

export interface VoucherPreview {
  code: string;
  name: string;
  discountType: VoucherType;
  discountAmount: number;
  /** The goods in the cart that can be ordered as they are, before the discount. */
  subtotal: number;
  /** What the customer would pay: the goods minus the discount. */
  total: number;
}

// Money is added in hundredths, as whole numbers, so there is no rounding error
const toCents = (amount: number): number => Math.round(amount * 100);

/**
 * Previews a voucher on the cart of the user: the goods come from the cart (the lines that can be
 * ordered right now, as the cart already works out), then every check of `CheckVoucherQuery` runs.
 * Nothing is taken and nothing is written.
 */
@QueryHandler(PreviewVoucherQuery)
export class PreviewVoucherHandler implements IQueryHandler<
  PreviewVoucherQuery,
  VoucherPreview
> {
  constructor(private readonly queryBus: QueryBus) {}

  async execute({
    userId,
    code,
  }: PreviewVoucherQuery): Promise<VoucherPreview> {
    const cart = await this.queryBus.execute<GetCartQuery, CartView>(
      new GetCartQuery(userId),
    );
    if (cart.lineCount === 0) {
      throw new VoucherDomainException(OrderErrorCodes.EMPTY_CART);
    }

    const { voucher, discountAmount } = await this.queryBus.execute<
      CheckVoucherQuery,
      CheckedVoucher
    >(new CheckVoucherQuery(userId, code, cart.subtotal));

    return {
      code: voucher.code,
      name: voucher.name,
      discountType: voucher.type,
      discountAmount,
      subtotal: cart.subtotal,
      total: (toCents(cart.subtotal) - toCents(discountAmount)) / 100,
    };
  }
}
