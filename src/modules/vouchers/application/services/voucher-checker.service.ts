import { Inject, Injectable } from '@nestjs/common';
import { VoucherErrorCodes } from '@/core/index.js';
import {
  Voucher,
  VoucherDomainException,
  type IVoucherRepository,
} from '../../domain/index.js';

export interface CheckedVoucher {
  voucher: Voucher;
  /** What the voucher takes off goods worth the `subtotal` that was checked. */
  discountAmount: number;
}

/**
 * The checks that need only Postgres (steps 1 to 3 of "when a voucher can be used"): the code
 * exists, the voucher is switched on and inside its dates (by the DATABASE clock), the goods reach
 * the minimum and something is left to take off. The checks that compete for uses (steps 4 and 5)
 * are Redis's job and happen after this.
 */
@Injectable()
export class VoucherChecker {
  constructor(
    @Inject('IVoucherRepository') private readonly repo: IVoucherRepository,
  ) {}

  /** Throws VOU-001, VOU-002 or VOU-003 when the voucher cannot be used for these goods. */
  async check(code: string, subtotal: number): Promise<CheckedVoucher> {
    const voucher = await this.repo.findByCode(Voucher.normalizeCode(code));
    if (!voucher) throw new VoucherDomainException(VoucherErrorCodes.NOT_FOUND);
    const now = await this.repo.databaseNow();
    return { voucher, discountAmount: voucher.assertUsable(now, subtotal) };
  }
}
