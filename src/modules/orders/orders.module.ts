import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';
import { CatalogModule } from '../catalog/catalog.module.js';
import { CartModule } from '../cart/cart.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { UsersModule } from '../users/users.module.js';
import { VouchersModule } from '../vouchers/vouchers.module.js';
import { ShippingModule } from '../shipping/shipping.module.js';
import {
  CancelOrderHandler,
  ConfirmOrderHandler,
  DeliverOrderHandler,
  ExpireDueOrdersHandler,
  FinishPendingCodOrdersHandler,
  GetOrderHandler,
  ListOrdersHandler,
  OrderMaintenance,
  OrderStockReturner,
  OrderVoucherReturner,
  PlaceOrderHandler,
  ReturnStockForCancelledOrdersHandler,
  ReturnVouchersForClosedOrdersHandler,
  ShipOrderHandler,
  StartOrderPaymentHandler,
  ReopenOrderHandler,
  ExpireOrderHandler,
  FindStuckPaymentOrdersHandler,
  GetOrderByIdHandler,
  CountOrdersByStatusHandler,
  OrderStatusFeedListener,
  OrderStatusStreamService,
  AdminCancelOrderHandler,
  AdminOrderService,
  CUSTOMER_CONTACT_PORT,
  OrderMailer,
  OrderCreatedNotificationListener,
  OrderShippedNotificationListener,
  OrderDeliveredNotificationListener,
} from './application/index.js';
import {
  OutboxPublisher,
  PrismaOrderRepository,
  PrismaOutboxStore,
  RedisOrderStatusFeed,
  UsersContactAdapter,
} from './infrastructure/index.js';
import { ORDER_STATUS_FEED } from './domain/index.js';
import { ordersConfig } from './orders.config.js';
import { appConfig } from '@/core/index.js';
import { AdminOrderController, OrderController } from './presentation/index.js';

const CommandHandlers = [
  PlaceOrderHandler,
  ConfirmOrderHandler,
  CancelOrderHandler,
  AdminCancelOrderHandler,
  ShipOrderHandler,
  DeliverOrderHandler,
  ExpireDueOrdersHandler,
  FinishPendingCodOrdersHandler,
  ReturnStockForCancelledOrdersHandler,
  ReturnVouchersForClosedOrdersHandler,
  StartOrderPaymentHandler,
  ReopenOrderHandler,
  ExpireOrderHandler,
];
const QueryHandlers = [
  GetOrderHandler,
  ListOrdersHandler,
  FindStuckPaymentOrdersHandler,
  GetOrderByIdHandler,
  CountOrdersByStatusHandler,
];

/**
 * Orders: placing them from the cart, their life (cancel, expiry, simulated delivery) and the
 * outbox that tells the rest of the system what happened. It reaches the other modules through the
 * services they export (the catalog's SKU lookup, the cart) and through the command and query
 * buses (inventory holds and confirms stock, the address book gives a snapshot). PrismaService,
 * RedisService, LockService and the event bus come from the global modules in AppModule.
 */
@Module({
  imports: [
    CqrsModule,
    ConfigModule.forFeature(ordersConfig),
    ConfigModule.forFeature(appConfig),
    CatalogModule, // SkuLookupService
    CartModule, // CartOrderingService
    InventoryModule, // the stock commands, through the command bus
    UsersModule, // the address query, through the query bus
    VouchersModule, // check and take a voucher use, give it back, through the buses
    ShippingModule,
  ],
  controllers: [OrderController, AdminOrderController],
  providers: [
    { provide: 'IOrderRepository', useClass: PrismaOrderRepository },
    { provide: 'IOutboxStore', useClass: PrismaOutboxStore },
    { provide: ORDER_STATUS_FEED, useClass: RedisOrderStatusFeed },
    { provide: CUSTOMER_CONTACT_PORT, useClass: UsersContactAdapter },
    OrderMailer,
    OrderCreatedNotificationListener,
    OrderShippedNotificationListener,
    OrderDeliveredNotificationListener,
    OrderStatusFeedListener,
    OrderStatusStreamService,
    OutboxPublisher,
    OrderStockReturner,
    OrderVoucherReturner,
    OrderMaintenance,
    AdminOrderService,
    ...CommandHandlers,
    ...QueryHandlers,
  ],
  exports: [AdminOrderService],
})
export class OrdersModule {}
