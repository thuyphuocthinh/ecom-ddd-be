import { CommandBus } from '@nestjs/cqrs';
import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  EVENT_BUS,
  type IEventBus,
  type IntegrationEvent,
} from '@/core/index.js';
import { OrderStatus } from '../../../orders/domain/index.js';
import {
  type IInboxStore,
  type IPaymentRepository,
} from '../../domain/index.js';
import { RefundPaymentCommand } from '../commands/refund-payment.command.js';

/** The queue of this consumer on the event bus, and the name its handled events are noted under. */
export const ORDER_EVENTS_CONSUMER = 'payments.order-events';

/**
 * A consumer of the event bus: when an order that was paid (CONFIRMED) is cancelled, the money of
 * its payment goes back.
 *
 * Implements 200Lab Bài 08 & 07:
 * - Atomic Transactional Inbox: records `event.id` in `InboxMessage` AND marks payments `REFUND_PENDING`
 *   inside a single database transaction. Delivery is at least once; duplicate messages return early.
 * - Decoupled Network I/O: calls gateway refund outside the database transaction so connections
 *   are not held open.
 * - Fault tolerant: if process crashes after the transaction, payment maintenance sweep (C)
 *   picks up the `REFUND_PENDING` payment and finishes it.
 */
@Injectable()
export class OrderStatusChangedListener implements OnModuleInit {
  private readonly logger = new Logger(OrderStatusChangedListener.name);

  constructor(
    @Inject(EVENT_BUS) private readonly bus: IEventBus,
    @Inject('IInboxStore') private readonly inbox: IInboxStore,
    @Inject('IPaymentRepository')
    private readonly payments: IPaymentRepository,
    private readonly commandBus: CommandBus,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe(
      { name: ORDER_EVENTS_CONSUMER, pattern: 'order.status_changed' },
      (event) => this.handle(event),
    );
  }

  async handle(event: IntegrationEvent): Promise<void> {
    const orderId = this.cancelledPaidOrder(event.data);
    if (!orderId) return; // some other change of an order: not ours

    // Atomic: records InboxMessage and transitions SUCCEEDED payments to REFUND_PENDING in 1 transaction
    const paymentsToRefund =
      await this.payments.markCancelledPaidOrderForRefund(orderId, {
        source: ORDER_EVENTS_CONSUMER,
        messageId: event.id,
      });

    // Network I/O (gateway refund) is executed OUTSIDE transaction (200Lab Bài 07)
    for (const payment of paymentsToRefund) {
      await this.commandBus.execute(
        new RefundPaymentCommand(payment.id, { markFirst: false }),
      );
    }
  }

  /** The order id when the event says a CONFIRMED order was cancelled; otherwise null. */
  private cancelledPaidOrder(data: unknown): string | null {
    if (!data || typeof data !== 'object') return null;
    const { orderId, from, to } = data as Record<string, unknown>;
    if (
      typeof orderId === 'string' &&
      orderId !== '' &&
      from === OrderStatus.CONFIRMED &&
      to === OrderStatus.CANCELLED
    ) {
      return orderId;
    }
    return null;
  }
}
