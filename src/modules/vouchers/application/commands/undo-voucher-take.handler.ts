import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import type { IVoucherUsageStore } from '../../domain/index.js';
import { UndoVoucherTakeCommand } from './undo-voucher-take.command.js';

/** Gives back the use an order took, at most once (the Lua step needs the order's record to still exist). */
@CommandHandler(UndoVoucherTakeCommand)
export class UndoVoucherTakeHandler implements ICommandHandler<
  UndoVoucherTakeCommand,
  boolean
> {
  constructor(
    @Inject('IVoucherUsageStore') private readonly store: IVoucherUsageStore,
  ) {}

  /** Returns whether a use was given back. */
  async execute({ orderId }: UndoVoucherTakeCommand): Promise<boolean> {
    const taken = await this.store.readTaken(orderId);
    if (!taken) return false;
    return this.store.undoTake(orderId, taken.voucherId, taken.userId);
  }
}
