import { CommandBus, CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Logger } from '@nestjs/common';
import { OrderErrorCodes } from '@/core/index.js';
import { ReleaseReservationCommand } from '../../../inventory/application/index.js';
import {
  OrderDomainException,
  OrderStatus,
  orderStatusChangedEvent,
  type IOrderRepository,
  type Order,
} from '../../domain/index.js';
import { OrderStockReturner } from '../services/order-stock-returner.service.js';
import { OrderVoucherReturner } from '../services/order-voucher-returner.service.js';
import { AdminCancelOrderCommand } from './admin-cancel-order.command.js';

/**
 * Admin cancels an order. Unlike customer cancel, this can cancel any order in the system,
 * but still strictly adheres to the state machine (can only cancel before shipping: PENDING or CONFIRMED)
 * and safely rolls back reserved inventory and restored vouchers.
 */
@CommandHandler(AdminCancelOrderCommand)
export class AdminCancelOrderHandler implements ICommandHandler<
  AdminCancelOrderCommand,
  Order
> {
  private readonly logger = new Logger(AdminCancelOrderHandler.name);

  constructor(
    @Inject('IOrderRepository') private readonly orders: IOrderRepository,
    private readonly returner: OrderStockReturner,
    private readonly voucherReturner: OrderVoucherReturner,
    private readonly commandBus: CommandBus,
  ) {}

  async execute({ orderId, reason }: AdminCancelOrderCommand): Promise<Order> {
    const order = await this.orders.findById(orderId);
    if (!order) throw new OrderDomainException(OrderErrorCodes.NOT_FOUND);
    if (!order.canMoveTo(OrderStatus.CANCELLED)) {
      throw new OrderDomainException(OrderErrorCodes.INVALID_STATE_TRANSITION);
    }

    if (reason) {
      this.logger.log(`Admin cancelling order ${orderId}. Reason: ${reason}`);
    }

    const from = order.status;
    const needsStockBack = from === OrderStatus.CONFIRMED;
    const cancelled = await this.orders.transition(
      orderId,
      from,
      OrderStatus.CANCELLED,
      orderStatusChangedEvent(order, from, OrderStatus.CANCELLED),
      needsStockBack ? { stockReturnPending: true } : undefined,
    );
    if (!cancelled) {
      throw new OrderDomainException(OrderErrorCodes.INVALID_STATE_TRANSITION);
    }

    if (!needsStockBack) {
      await this.giveBackHold(orderId);
      await this.voucherReturner.giveBackQuietly(cancelled);
      return cancelled;
    }
    const result = await this.putStockBack(orderId, cancelled);
    await this.voucherReturner.giveBackQuietly(cancelled);
    return result;
  }

  private async giveBackHold(orderId: string): Promise<void> {
    try {
      await this.commandBus.execute(new ReleaseReservationCommand(orderId));
    } catch (error) {
      this.logger.error(
        `Order ${orderId} cancelled by admin but held stock could not be given back: ${(error as Error).message}`,
      );
    }
  }

  private async putStockBack(
    orderId: string,
    cancelled: Order,
  ): Promise<Order> {
    try {
      await this.returner.putBack(orderId);
    } catch (error) {
      this.logger.error(
        `Order ${orderId} cancelled by admin but stock could not be put back yet: ${(error as Error).message}`,
      );
      return cancelled;
    }
    return (await this.orders.findById(orderId)) ?? cancelled;
  }
}
