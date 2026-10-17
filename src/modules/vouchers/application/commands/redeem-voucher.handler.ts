import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Logger } from '@nestjs/common';
import { VoucherErrorCodes } from '@/core/index.js';
import {
  VoucherDomainException,
  type IVoucherUsageStore,
} from '../../domain/index.js';
import { VoucherChecker } from '../services/voucher-checker.service.js';
import { VoucherUsageRebuilder } from '../services/voucher-usage-rebuilder.service.js';
import { RedeemVoucherCommand } from './redeem-voucher.command.js';

// Each pass asks Redis once; a pass is repeated only after rebuilding counters Redis had lost
const MAX_TAKE_PASSES = 3;

export interface RedeemVoucherResult {
  voucherId: string;
  code: string;
  /** What the order's total goes down by. */
  discountAmount: number;
}

/**
 * Takes one use of a voucher for an order. The order of work is what keeps it safe:
 *
 *  1. Postgres: the voucher exists, is on, is inside its dates, and fits the goods. This is also
 *     where the limits are read, fresh every time.
 *  2. Redis (one Lua step): take a use if the voucher has one left AND the user has not used up
 *     their share. This is where buyers compete.
 *
 * Nothing is written to Postgres here: the use becomes permanent when the order is saved, in the
 * same transaction. A process that dies after step 2 and before the order is saved leaves a use
 * taken for an order that does not exist; the "took a use" record left by step 2 lets the repair
 * job find it.
 */
@CommandHandler(RedeemVoucherCommand)
export class RedeemVoucherHandler implements ICommandHandler<
  RedeemVoucherCommand,
  RedeemVoucherResult
> {
  private readonly logger = new Logger(RedeemVoucherHandler.name);

  constructor(
    private readonly checker: VoucherChecker,
    @Inject('IVoucherUsageStore') private readonly store: IVoucherUsageStore,
    private readonly rebuilder: VoucherUsageRebuilder,
  ) {}

  async execute(command: RedeemVoucherCommand): Promise<RedeemVoucherResult> {
    const { orderId, userId, code, subtotal } = command;
    const { voucher, discountAmount } = await this.checker.check(
      code,
      subtotal,
    );
    const result = {
      voucherId: voucher.id,
      code: voucher.code,
      discountAmount,
    };

    for (let pass = 1; pass <= MAX_TAKE_PASSES; pass++) {
      const taken = await this.store.take({
        orderId,
        voucherId: voucher.id,
        userId,
        totalLimit: voucher.totalLimit,
        perUserLimit: voucher.perUserLimit,
      });

      switch (taken.kind) {
        case 'TAKEN':
        case 'ALREADY_TAKEN':
          return result;
        case 'OTHER_VOUCHER':
          throw new VoucherDomainException(
            VoucherErrorCodes.ORDER_HOLDS_ANOTHER_VOUCHER,
          );
        case 'USED_UP':
          throw new VoucherDomainException(VoucherErrorCodes.USED_UP);
        case 'USER_LIMIT':
          throw new VoucherDomainException(
            VoucherErrorCodes.USER_LIMIT_REACHED,
          );
        case 'MISSING':
          // Redis lost these counters: that is not "used up". Rebuild them, then ask again.
          if (taken.total) await this.rebuilder.rebuildTotal(voucher.id);
          if (taken.user) {
            await this.rebuilder.rebuildForUser(voucher.id, userId);
          }
      }
    }

    this.logger.error(
      `Order ${orderId}: Redis kept losing the voucher counters after ${MAX_TAKE_PASSES} passes`,
    );
    throw new VoucherDomainException(VoucherErrorCodes.UNAVAILABLE);
  }
}
