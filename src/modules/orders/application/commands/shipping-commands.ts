import { ICommand } from '@nestjs/cqrs';
import type { OrderId } from '@/core/index.js';

/** Admin: a confirmed order leaves the warehouse (CONFIRMED to SHIPPING). Simulated delivery. */
export class ShipOrderCommand implements ICommand {
  constructor(public readonly orderId: OrderId | string) {}
}

/** Admin: the order reached the customer (SHIPPING to DELIVERED). Simulated delivery. */
export class DeliverOrderCommand implements ICommand {
  constructor(public readonly orderId: OrderId | string) {}
}
