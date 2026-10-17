import { IQuery } from '@nestjs/cqrs';

/**
 * Can this user use this voucher on goods worth `subtotal`? Runs every check (steps 1 to 5 of
 * "when a voucher can be used") and changes nothing: no use is taken.
 */
export class CheckVoucherQuery implements IQuery {
  constructor(
    public readonly userId: string,
    public readonly code: string,
    public readonly subtotal: number,
    /**
     * The order that is being placed, when there is one. An order that already took a use of this
     * voucher (its request is being sent again) is not counted against itself: its own use does
     * not make the voucher "used up" or "used up by this person" for it.
     */
    public readonly orderId?: string,
  ) {}
}
