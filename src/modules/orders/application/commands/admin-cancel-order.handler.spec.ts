import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CommandBus } from '@nestjs/cqrs';
import { OrderErrorCodes } from '@/core/index.js';
import { AdminCancelOrderHandler } from './admin-cancel-order.handler.js';
import { AdminCancelOrderCommand } from './admin-cancel-order.command.js';
import {
  OrderDomainException,
  OrderStatus,
  PaymentMethod,
  type IOrderRepository,
  type Order,
} from '../../domain/index.js';
import { OrderStockReturner } from '../services/order-stock-returner.service.js';
import { OrderVoucherReturner } from '../services/order-voucher-returner.service.js';
import { ReleaseReservationCommand } from '../../../inventory/application/index.js';

describe('AdminCancelOrderHandler', () => {
  let handler: AdminCancelOrderHandler;
  let orders: {
    findById: ReturnType<typeof vi.fn>;
    transition: ReturnType<typeof vi.fn>;
  };
  let returner: {
    putBack: ReturnType<typeof vi.fn>;
  };
  let voucherReturner: {
    giveBackQuietly: ReturnType<typeof vi.fn>;
  };
  let commandBus: {
    execute: ReturnType<typeof vi.fn>;
  };

  const createFakeOrder = (status: OrderStatus): Order =>
    ({
      id: 'ord_123',
      userId: 'usr_1',
      status,
      paymentMethod: PaymentMethod.COD,
      items: [],
      shippingAddress: {} as any,
      total: 100000,
      discountAmount: 0,
      voucherCode: null,
      voucherId: null,
      stockReturnPending: false,
      voucherReturnPending: false,
      expiresAt: new Date(),
      confirmedAt: null,
      shippedAt: null,
      deliveredAt: null,
      cancelledAt: null,
      expiredAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      canMoveTo: (to: OrderStatus) =>
        status === OrderStatus.PENDING || status === OrderStatus.CONFIRMED
          ? to === OrderStatus.CANCELLED
          : false,
    }) as unknown as Order;

  beforeEach(() => {
    orders = {
      findById: vi.fn(),
      transition: vi.fn(),
    };
    returner = {
      putBack: vi.fn(),
    };
    voucherReturner = {
      giveBackQuietly: vi.fn(),
    };
    commandBus = {
      execute: vi.fn(),
    };

    handler = new AdminCancelOrderHandler(
      orders as unknown as IOrderRepository,
      returner as unknown as OrderStockReturner,
      voucherReturner as unknown as OrderVoucherReturner,
      commandBus as unknown as CommandBus,
    );
  });

  it('throws NOT_FOUND when order does not exist', async () => {
    orders.findById.mockResolvedValue(null);

    await expect(
      handler.execute(new AdminCancelOrderCommand('ord_missing')),
    ).rejects.toMatchObject({
      code: OrderErrorCodes.NOT_FOUND.code,
    });
  });

  it('throws INVALID_STATE_TRANSITION when order is in DELIVERED status', async () => {
    const deliveredOrder = createFakeOrder(OrderStatus.DELIVERED);
    orders.findById.mockResolvedValue(deliveredOrder);

    await expect(
      handler.execute(new AdminCancelOrderCommand('ord_123')),
    ).rejects.toMatchObject({
      code: OrderErrorCodes.INVALID_STATE_TRANSITION.code,
    });
  });

  it('cancels PENDING order, releases hold reservation, and refunds voucher', async () => {
    const pendingOrder = createFakeOrder(OrderStatus.PENDING);
    const cancelledOrder = { ...pendingOrder, status: OrderStatus.CANCELLED };

    orders.findById.mockResolvedValue(pendingOrder);
    orders.transition.mockResolvedValue(cancelledOrder);

    const result = await handler.execute(
      new AdminCancelOrderCommand('ord_123', 'Khách hàng đổi ý'),
    );

    expect(orders.transition).toHaveBeenCalledWith(
      'ord_123',
      OrderStatus.PENDING,
      OrderStatus.CANCELLED,
      expect.anything(),
      undefined,
    );
    expect(commandBus.execute).toHaveBeenCalledWith(
      expect.any(ReleaseReservationCommand),
    );
    expect(voucherReturner.giveBackQuietly).toHaveBeenCalledWith(
      cancelledOrder,
    );
    expect(result.status).toBe(OrderStatus.CANCELLED);
  });

  it('cancels CONFIRMED order with stockReturnPending and calls returner.putBack', async () => {
    const confirmedOrder = createFakeOrder(OrderStatus.CONFIRMED);
    const cancelledOrder = { ...confirmedOrder, status: OrderStatus.CANCELLED };

    orders.findById
      .mockResolvedValueOnce(confirmedOrder)
      .mockResolvedValueOnce(cancelledOrder);
    orders.transition.mockResolvedValue(cancelledOrder);
    returner.putBack.mockResolvedValue(undefined);

    const result = await handler.execute(
      new AdminCancelOrderCommand('ord_123'),
    );

    expect(orders.transition).toHaveBeenCalledWith(
      'ord_123',
      OrderStatus.CONFIRMED,
      OrderStatus.CANCELLED,
      expect.anything(),
      { stockReturnPending: true },
    );
    expect(returner.putBack).toHaveBeenCalledWith('ord_123');
    expect(voucherReturner.giveBackQuietly).toHaveBeenCalledWith(
      cancelledOrder,
    );
    expect(result.status).toBe(OrderStatus.CANCELLED);
  });
});
