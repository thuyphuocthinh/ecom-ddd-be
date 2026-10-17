import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { VoucherErrorCodes } from '@/core/index.js';
import {
  VoucherDomainException,
  type IVoucherUsageStore,
} from '../../domain/index.js';
import {
  VoucherChecker,
  type CheckedVoucher,
} from '../services/voucher-checker.service.js';
import { VoucherUsageReader } from '../services/voucher-usage-reader.service.js';
import { CheckVoucherQuery } from './check-voucher.query.js';

/**
 * The checks in order, the first problem is the one reported: the code exists (VOU-001), the
 * voucher is on and inside its dates (VOU-002), the goods fit it (VOU-003), a use is left
 * (VOU-004), this user has not used up their share (VOU-005). The first three only read Postgres;
 * the last two only READ the counters, they do not take anything: when it is time to order, the
 * Lua step takes a use and is the one that decides.
 */
@QueryHandler(CheckVoucherQuery)
export class CheckVoucherHandler implements IQueryHandler<
  CheckVoucherQuery,
  CheckedVoucher
> {
  constructor(
    private readonly checker: VoucherChecker,
    private readonly usage: VoucherUsageReader,
    @Inject('IVoucherUsageStore') private readonly store: IVoucherUsageStore,
  ) {}

  async execute({
    userId,
    code,
    subtotal,
    orderId,
  }: CheckVoucherQuery): Promise<CheckedVoucher> {
    const checked = await this.checker.check(code, subtotal);
    const { voucher } = checked;

    // A request sent again for an order that already took its use: that use is this order's own,
    // so it must not count against it (the take that follows will see it and take nothing more)
    if (orderId) {
      const taken = await this.store.readTaken(orderId);
      if (taken?.voucherId === voucher.id && taken.userId === userId) {
        return checked;
      }
    }

    const counters = (await this.usage.read(userId, [voucher.id])).get(
      voucher.id,
    );
    if (!counters)
      throw new VoucherDomainException(VoucherErrorCodes.UNAVAILABLE);
    if (counters.used >= voucher.totalLimit) {
      throw new VoucherDomainException(VoucherErrorCodes.USED_UP);
    }
    if (counters.usedByUser >= voucher.perUserLimit) {
      throw new VoucherDomainException(VoucherErrorCodes.USER_LIMIT_REACHED);
    }
    return checked;
  }
}
