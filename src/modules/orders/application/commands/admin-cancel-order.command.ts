import { ICommand } from '@nestjs/cqrs';

/** Admin cancels any order before it ships (PENDING or CONFIRMED). */
export class AdminCancelOrderCommand implements ICommand {
  constructor(
    public readonly orderId: string,
    public readonly reason?: string,
  ) {}
}
