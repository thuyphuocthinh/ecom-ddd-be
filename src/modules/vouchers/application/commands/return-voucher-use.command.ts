import { ICommand } from '@nestjs/cqrs';

/**
 * An order that used a voucher was cancelled or expired: give its use back so somebody can use it
 * again. Safe to send again for the same order: the use goes back only once.
 */
export class ReturnVoucherUseCommand implements ICommand {
  constructor(
    public readonly orderId: string,
    public readonly voucherId: string,
    public readonly userId: string,
  ) {}
}
