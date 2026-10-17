import { Inject, Injectable, Logger } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ReturnVoucherUseCommand } from '../../../vouchers/application/index.js';
import type { IOrderRepository, Order } from '../../domain/index.js';

/**
 * Gives the voucher use of a closed order back (it was taken when the order was placed) and then
 * takes the "voucher use still to give back" flag off the order. The order was closed FIRST (the
 * flag was set in the same update), so a crash anywhere in here leaves the flag on and the sweep
 * calls this again. Giving back twice is impossible: the vouchers module gives a use back only
 * once per order.
 *
 * An order without a voucher is skipped: nothing to give back, and the flag was never set.
 */
@Injectable()
export class OrderVoucherReturner {
  private readonly logger = new Logger(OrderVoucherReturner.name);

  constructor(
    @Inject('IOrderRepository') private readonly orders: IOrderRepository,
    private readonly commandBus: CommandBus,
  ) {}

  /** Throws when the vouchers module cannot be reached, with the flag still on. */
  async giveBack(
    order: Pick<Order, 'id' | 'userId' | 'voucherId'>,
  ): Promise<void> {
    if (!order.voucherId) return;
    await this.commandBus.execute(
      new ReturnVoucherUseCommand(order.id, order.voucherId, order.userId),
    );
    await this.orders.clearVoucherReturnPending(order.id);
  }

  /** The same, for the sweep, which only knows the id of the order. */
  async giveBackById(orderId: string): Promise<void> {
    const order = await this.orders.findById(orderId);
    if (order) await this.giveBack(order);
  }

  /**
   * Right after the order was closed: try at once, and never throw. The order is closed whatever
   * happens here; if this fails the flag stays on and the sweep gives the use back.
   */
  async giveBackQuietly(
    order: Pick<Order, 'id' | 'userId' | 'voucherId'>,
  ): Promise<void> {
    try {
      await this.giveBack(order);
    } catch (error) {
      this.logger.error(
        `Order ${order.id} is closed but its voucher use could not be given back yet (the sweep will): ${(error as Error).message}`,
      );
    }
  }
}
