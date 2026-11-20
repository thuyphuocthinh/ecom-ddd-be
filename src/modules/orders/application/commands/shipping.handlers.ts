import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Optional } from '@nestjs/common';
import { LockService, OrderErrorCodes, PrismaService } from '@/core/index.js';
import {
  OrderDomainException,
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
import { ShipmentStatus } from '../../../shipping/domain/enums/shipment-status.enum.js';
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
      if (!order) {
        throw new OrderDomainException(OrderErrorCodes.NOT_FOUND);
      }

      // 1. Fail-fast: Kiểm tra trạng thái đơn hàng TRƯỚC KHI gọi mạng sang GHN
      if (!order.canMoveTo(OrderStatus.SHIPPING)) {
        throw new OrderDomainException(
          OrderErrorCodes.INVALID_STATE_TRANSITION,
        );
      }

      let carrier = ShippingCarrier.GHN;
      let trackingCode: string | undefined;

      // 2. Khởi tạo vận đơn trực tiếp sang GHN (chỉ khi đơn hợp lệ)
      if (this.shippingService) {
        const addr = order.shippingAddress;
        const shipmentResult = await this.shippingService.createShipment({
          orderId: order.id,
          orderNumber: order.id,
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
            weightInGrams: payload?.weightInGrams ?? order.totalWeightInGrams,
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
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  async execute({ orderId }: DeliverOrderCommand): Promise<Order> {
    const moved = await moveOrder(
      this.orders,
      orderId,
      OrderStatus.DELIVERED,
      undefined,
      (order) => new OrderDeliveredEvent(order.id, order.userId),
    );

    // Đồng bộ trạng thái Shipment sang DELIVERED (nếu có PrismaService)
    if (this.prisma) {
      await this.prisma.shipment.updateMany({
        where: { orderId },
        data: { status: ShipmentStatus.DELIVERED },
      });
    }

    return moved;
  }
}
