import { ICommand } from '@nestjs/cqrs';
import type { OrderId } from '@/core/index.js';
import type { AdminShipOrderPayload } from '../admin-order.types.js';

/** Admin: a confirmed order leaves the warehouse (CONFIRMED to SHIPPING) via carrier. */
export class ShipOrderCommand implements ICommand {
  constructor(
    public readonly orderId: OrderId | string,
    public readonly payload?: AdminShipOrderPayload,
  ) {}
}

/** Admin: the order reached the customer (SHIPPING to DELIVERED). Simulated delivery. */
export class DeliverOrderCommand implements ICommand {
  constructor(public readonly orderId: OrderId | string) {}
}
