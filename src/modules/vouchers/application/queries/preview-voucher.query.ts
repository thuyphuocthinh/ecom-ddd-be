import { IQuery } from '@nestjs/cqrs';

/** How much would this voucher take off the cart of this user right now? Takes no use. */
export class PreviewVoucherQuery implements IQuery {
  constructor(
    public readonly userId: string,
    public readonly code: string,
  ) {}
}
