import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import type { IVoucherUsageStore } from '../../domain/index.js';
import { ReturnVoucherUseCommand } from './return-voucher-use.command.js';

/**
 * Puts the use of a closed order back in the counters. The order was changed FIRST (it is
 * CANCELLED or EXPIRED, with its "use still to give back" flag on), so a crash anywhere around
 * here leaves the flag on and the sweep calls this again. Giving back twice is impossible: the
 * Lua step writes a "given back" marker and only the call that wrote it lowers the counters.
 */
@CommandHandler(ReturnVoucherUseCommand)
export class ReturnVoucherUseHandler implements ICommandHandler<
  ReturnVoucherUseCommand,
  boolean
> {
  constructor(
    @Inject('IVoucherUsageStore') private readonly store: IVoucherUsageStore,
  ) {}

  /** Returns whether THIS call gave the use back (false: it had been given back already). */
  async execute({
    orderId,
    voucherId,
    userId,
  }: ReturnVoucherUseCommand): Promise<boolean> {
    return this.store.giveBack(orderId, voucherId, userId);
  }
}
