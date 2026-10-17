import { IQuery } from '@nestjs/cqrs';

/** The vouchers running now, each with whether this user can use it on their cart and why not. */
export class ListVouchersQuery implements IQuery {
  constructor(public readonly userId: string) {}
}
