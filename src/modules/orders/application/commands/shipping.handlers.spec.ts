import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ShipOrderHandler, DeliverOrderHandler } from './shipping.handlers.js';
import { ShipOrderCommand, DeliverOrderCommand } from './shipping-commands.js';
import {
  OrderStatus,
  PaymentMethod,
  type IOrderRepository,
} from '../../domain/index.js';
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
    paymentMethod: PaymentMethod.COD,
    total: 350000,
    shippingAddress: {
      recipientName: 'Anh Long',
      phone: '0987654321',
      street: '123 Le Loi',
      wardName: 'Phuong Ben Nghe',
      provinceName: 'TP Ho Chi Minh',
      wardCode: '21012',
    },
    items: [
      {
        skuId: 'sku-1',
        productName: 'Ao thun',
        quantity: 2,
        unitPrice: 100000,
      },
    ],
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

  it('ShipOrderHandler gọi shippingService.createShipment khi có shippingService', async () => {
    const mockShippingService = {
      createShipment: vi.fn().mockResolvedValue({ trackingCode: 'GHN123' }),
    };
    const handlerWithService = new ShipOrderHandler(
      ordersRepo as unknown as IOrderRepository,
      undefined,
      mockShippingService as any,
    );
    const cmd = new ShipOrderCommand('ord_123', { weightInGrams: 700 });
    const result = await handlerWithService.execute(cmd);

    expect(result.status).toBe(OrderStatus.SHIPPING);
    expect(mockShippingService.createShipment).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'ord_123',
        orderNumber: 'ord_123',
        carrier: 'GHN',
        parcel: expect.objectContaining({ weightInGrams: 700 }),
      }),
    );
  });

  it('ShipOrderHandler fail-fast: không gọi shippingService nếu order không thể chuyển sang SHIPPING', async () => {
    const mockShippingService = {
      createShipment: vi.fn(),
    };
    ordersRepo.findById.mockResolvedValue({
      ...fakeOrder,
      status: OrderStatus.SHIPPING,
      canMoveTo: vi.fn().mockReturnValue(false),
    });

    const handlerWithService = new ShipOrderHandler(
      ordersRepo as unknown as IOrderRepository,
      undefined,
      mockShippingService as any,
    );

    await expect(
      handlerWithService.execute(new ShipOrderCommand('ord_123')),
    ).rejects.toThrow();

    expect(mockShippingService.createShipment).not.toHaveBeenCalled();
  });

  it('DeliverOrderHandler chuyển trạng thái sang DELIVERED và đồng bộ bảng shipment', async () => {
    const mockPrisma = {
      shipment: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const deliverHandlerWithPrisma = new DeliverOrderHandler(
      ordersRepo as unknown as IOrderRepository,
      mockPrisma as any,
    );

    ordersRepo.findById.mockResolvedValue({
      ...fakeOrder,
      status: OrderStatus.SHIPPING,
    });

    const cmd = new DeliverOrderCommand('ord_123');
    const result = await deliverHandlerWithPrisma.execute(cmd);

    expect(result.status).toBe(OrderStatus.DELIVERED);
    expect(mockPrisma.shipment.updateMany).toHaveBeenCalledWith({
      where: { orderId: 'ord_123' },
      data: { status: 'DELIVERED' },
    });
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
