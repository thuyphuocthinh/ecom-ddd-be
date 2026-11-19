import { randomUUID } from 'node:crypto';
import type { OutboxEventDraft } from './order-events.js';

export const ORDER_DELIVERED = 'order.delivered';

export class OrderDeliveredEvent implements OutboxEventDraft {
  readonly id: string = randomUUID();
  readonly type: string = ORDER_DELIVERED;
  readonly aggregateId: string;
  readonly payload: {
    orderId: string;
    userId: string;
    deliveredAt?: Date | string;
  };

  constructor(orderId: string, userId: string, deliveredAt?: Date | string) {
    this.aggregateId = orderId;
    this.payload = { orderId, userId, deliveredAt };
  }
}
