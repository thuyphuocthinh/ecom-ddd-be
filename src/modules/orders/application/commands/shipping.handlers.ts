import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Optional } from '@nestjs/common';
import { LockService } from '@/core/index.js';
import {
  OrderStatus,
  PaymentMethod,
  type IOrderRepository,
  type Order,
} from '../../domain/index.js';
import { OrderShippedEvent } from '../../domain/events/order-shipped.event.js';
import { OrderDeliveredEvent } from '../../domain/events/order-delivered.event.js';
import { moveOrder } from '../order-move.js';
import { DeliverOrderCommand, ShipOrderCommand } from './shipping-commands.js';
import { ShippingService } from '../../../shipping/application/services/shipping.service.js';
import { ShippingCarrier } from '../../../shipping/domain/enums/shipping-carrier.enum.js';
import { shippingDispatchLock } from '../../../shipping/domain/services/shipping-lock.js';

@CommandHandler(ShipOrderCommand)
export class ShipOrderHandler implements ICommandHandler<
  ShipOrderCommand,
  Order
> {
  constructor(
    @Inject('IOrderRepository') private readonly orders: IOrderRepository,
    @Optional() private readonly lock?: LockService,
    @Optional() private readonly shippingService?: ShippingService,
  ) {}

  async execute({ orderId, payload }: ShipOrderCommand): Promise<Order> {
    const runWork = async (): Promise<Order> => {
      const order = await this.orders.findById(orderId);
      let carrier = ShippingCarrier.GHN;
      let trackingCode: string | undefined;

      // 1. Khởi tạo vận đơn trực tiếp sang GHN (nếu ShippingService được cấu hình)
      if (this.shippingService && order) {
        const addr = order.shippingAddress;
        const shipmentResult = await this.shippingService.createShipment({
          orderId: order.id,
          carrier,
          codAmount:
            order.paymentMethod === PaymentMethod.COD ? Number(order.total) : 0,
          address: {
            recipientName: addr.recipientName,
            phone: addr.phone,
            street: addr.street,
            wardName: addr.wardName,
            provinceName: addr.provinceName,
            wardCode: addr.wardCode,
          },
          items: order.items.map((i) => ({
            skuId: i.skuId,
            productName: i.productName,
            quantity: i.quantity,
            unitPrice: Number(i.unitPrice),
          })),
          parcel: {
            weightInGrams: payload?.weightInGrams ?? 500,
            length: payload?.length,
            width: payload?.width,
            height: payload?.height,
            note: payload?.note,
            requiredNote: payload?.requiredNote ?? 'CHOXEMHANGKHONGTHU',
          },
        });

        trackingCode = shipmentResult.trackingCode;
      }

      // 2. Chỉ khi GHN tạo thành công mới chuyển Order sang SHIPPING & phát OrderShippedEvent
      // Nếu GHN quăng ShippingDomainException ở bước 1, flow dừng ngay, Order vẫn giữ CONFIRMED
      return moveOrder(
        this.orders,
        orderId,
        OrderStatus.SHIPPING,
        undefined,
        (updated) =>
          new OrderShippedEvent(
            updated.id,
            updated.userId,
            carrier,
            trackingCode,
          ),
      );
    };

    // 3. Chống click đúp (Double-click / Concurrency) bằng LockService chuẩn của Core
    if (this.lock) {
      return this.lock.run(shippingDispatchLock(orderId), runWork, {
        ttlMs: 30_000,
        waitMs: 5_000,
      });
    }

    return runWork();
  }
}

@CommandHandler(DeliverOrderCommand)
export class DeliverOrderHandler implements ICommandHandler<
  DeliverOrderCommand,
  Order
> {
  constructor(
    @Inject('IOrderRepository') private readonly orders: IOrderRepository,
  ) {}

  execute({ orderId }: DeliverOrderCommand): Promise<Order> {
    return moveOrder(
      this.orders,
      orderId,
      OrderStatus.DELIVERED,
      undefined,
      (order) => new OrderDeliveredEvent(order.id, order.userId),
    );
  }
}
