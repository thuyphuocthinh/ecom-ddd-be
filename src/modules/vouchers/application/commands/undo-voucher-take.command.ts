import { ICommand } from '@nestjs/cqrs';

/**
 * The order that took a use was refused for good (it will never be saved): give the use back now.
 * Does nothing when the order took no use, or its use was already given back.
 */
export class UndoVoucherTakeCommand implements ICommand {
  constructor(public readonly orderId: string) {}
}
