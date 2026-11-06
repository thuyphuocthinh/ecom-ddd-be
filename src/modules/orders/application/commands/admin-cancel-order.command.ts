import { ICommand } from '@nestjs/cqrs';
import type { OrderId } from '@/core/index.js';

/** Admin cancels any order before it ships (PENDING or CONFIRMED). */
export class AdminCancelOrderCommand implements ICommand {
  constructor(
    public readonly orderId: OrderId | string,
    public readonly reason?: string,
  ) {}
}
