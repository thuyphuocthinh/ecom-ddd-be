import { randomUUID } from 'node:crypto';
import type { OutboxEventDraft } from './order-events.js';

export const ORDER_SHIPPED = 'order.shipped';

export class OrderShippedEvent implements OutboxEventDraft {
  readonly id: string = randomUUID();
  readonly type: string = ORDER_SHIPPED;
  readonly aggregateId: string;
  readonly payload: {
    orderId: string;
    userId: string;
    carrier?: string;
    trackingCode?: string;
  };

  constructor(
    orderId: string,
    userId: string,
    carrier?: string,
    trackingCode?: string,
  ) {
    this.aggregateId = orderId;
    this.payload = { orderId, userId, carrier, trackingCode };
  }
}
