import { ICommand } from '@nestjs/cqrs';

/**
 * An order is being placed with a voucher: check the voucher again, work out the discount for
 * these goods (`subtotal`, before any discount) and take one use of it for this order. Safe to send
 * again for the same order: the second time takes nothing more.
 */
export class RedeemVoucherCommand implements ICommand {
  constructor(
    public readonly orderId: string,
    public readonly userId: string,
    public readonly code: string,
    public readonly subtotal: number,
  ) {}
}
