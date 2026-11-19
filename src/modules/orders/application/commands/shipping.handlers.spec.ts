import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ShipOrderHandler, DeliverOrderHandler } from './shipping.handlers.js';
import { ShipOrderCommand, DeliverOrderCommand } from './shipping-commands.js';
import { OrderStatus, type IOrderRepository } from '../../domain/index.js';
import {
  ORDER_SHIPPED,
  ORDER_DELIVERED,
} from '../../domain/events/order-events.js';

describe('Shipping Handlers (ShipOrderHandler & DeliverOrderHandler)', () => {
  let ordersRepo: {
    findById: ReturnType<typeof vi.fn>;
    transition: ReturnType<typeof vi.fn>;
  };
  let shipHandler: ShipOrderHandler;
  let deliverHandler: DeliverOrderHandler;

  const fakeOrder = {
    id: 'ord_123',
    userId: 'user_456',
    status: OrderStatus.CONFIRMED,
    canMoveTo: vi.fn().mockReturnValue(true),
  };

  beforeEach(() => {
    ordersRepo = {
      findById: vi.fn().mockResolvedValue(fakeOrder),
      transition: vi.fn().mockImplementation(async (orderId, from, to) => ({
        ...fakeOrder,
        status: to,
      })),
    };
    shipHandler = new ShipOrderHandler(
      ordersRepo as unknown as IOrderRepository,
    );
    deliverHandler = new DeliverOrderHandler(
      ordersRepo as unknown as IOrderRepository,
    );
  });

  it('ShipOrderHandler chuyển trạng thái sang SHIPPING và gửi OrderShippedEvent vào outbox', async () => {
    const cmd = new ShipOrderCommand('ord_123');
    const result = await shipHandler.execute(cmd);

    expect(result.status).toBe(OrderStatus.SHIPPING);
    expect(ordersRepo.transition).toHaveBeenCalledWith(
      'ord_123',
      OrderStatus.CONFIRMED,
      OrderStatus.SHIPPING,
      expect.arrayContaining([
        expect.objectContaining({
          type: ORDER_SHIPPED,
          aggregateId: 'ord_123',
        }),
      ]),
      undefined,
    );
  });

  it('DeliverOrderHandler chuyển trạng thái sang DELIVERED và gửi OrderDeliveredEvent vào outbox', async () => {
    ordersRepo.findById.mockResolvedValue({
      ...fakeOrder,
      status: OrderStatus.SHIPPING,
    });

    const cmd = new DeliverOrderCommand('ord_123');
    const result = await deliverHandler.execute(cmd);

    expect(result.status).toBe(OrderStatus.DELIVERED);
    expect(ordersRepo.transition).toHaveBeenCalledWith(
      'ord_123',
      OrderStatus.SHIPPING,
      OrderStatus.DELIVERED,
      expect.arrayContaining([
        expect.objectContaining({
          type: ORDER_DELIVERED,
          aggregateId: 'ord_123',
        }),
      ]),
      undefined,
    );
  });
});
