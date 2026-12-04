import { Module } from '@nestjs/common';
import {
  DeliverNotificationWorker,
  FanoutNotificationWorker,
  NOTIFICATION_EVENT_HANDLERS,
  NotificationEventsListener,
  NotificationHandlerRegistry,
  NotificationQueryService,
  OrderNotificationHandler,
  PaymentNotificationHandler,
  SupportNotificationHandler,
  VoucherNotificationHandler,
} from './application/index.js';
import {
  NOTIFICATION_RECIPIENT_PORT,
  NOTIFICATION_REPOSITORY,
} from './domain/index.js';
import {
  PrismaNotificationRecipientAdapter,
  PrismaNotificationRepository,
} from './infrastructure/index.js';
import {
  AdminNotificationController,
  NotificationController,
} from './presentation/index.js';

@Module({
  controllers: [NotificationController, AdminNotificationController],
  providers: [
    {
      provide: NOTIFICATION_REPOSITORY,
      useClass: PrismaNotificationRepository,
    },
    {
      provide: NOTIFICATION_RECIPIENT_PORT,
      useClass: PrismaNotificationRecipientAdapter,
    },
    OrderNotificationHandler,
    PaymentNotificationHandler,
    SupportNotificationHandler,
    VoucherNotificationHandler,
    {
      provide: NOTIFICATION_EVENT_HANDLERS,
      useFactory: (
        order: OrderNotificationHandler,
        payment: PaymentNotificationHandler,
        support: SupportNotificationHandler,
        voucher: VoucherNotificationHandler,
      ) => [order, payment, support, voucher],
      inject: [
        OrderNotificationHandler,
        PaymentNotificationHandler,
        SupportNotificationHandler,
        VoucherNotificationHandler,
      ],
    },
    NotificationHandlerRegistry,
    NotificationEventsListener,
    DeliverNotificationWorker,
    FanoutNotificationWorker,
    NotificationQueryService,
  ],
  exports: [NotificationQueryService],
})
export class NotificationsModule {}
