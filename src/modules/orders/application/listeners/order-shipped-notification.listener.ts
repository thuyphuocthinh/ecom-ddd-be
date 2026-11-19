import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  EVENT_BUS,
  type IEventBus,
  type IntegrationEvent,
  appConfig,
  type AppConfig,
  EMAIL_DISPATCHER,
  type IEmailDispatcher,
} from '@/core/index.js';
import { ORDER_SHIPPED, type IOrderRepository } from '../../domain/index.js';
import {
  CUSTOMER_CONTACT_PORT,
  type ICustomerContactPort,
} from '../ports/customer-contact.port.js';
import { buildOrderShippingEmail } from '../services/order-email.template.js';

export const ORDER_SHIPPED_CONSUMER = 'orders.shipped-notification';

@Injectable()
export class OrderShippedNotificationListener implements OnModuleInit {
  private readonly logger = new Logger(OrderShippedNotificationListener.name);

  constructor(
    @Inject(EVENT_BUS) private readonly bus: IEventBus,
    @Inject('IOrderRepository') private readonly orders: IOrderRepository,
    @Inject(CUSTOMER_CONTACT_PORT)
    private readonly contactPort: ICustomerContactPort,
    @Inject(EMAIL_DISPATCHER)
    private readonly emailDispatcher: IEmailDispatcher,
    @Inject(appConfig.KEY) private readonly app: AppConfig,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe(
      { name: ORDER_SHIPPED_CONSUMER, pattern: ORDER_SHIPPED },
      (event) => this.handle(event),
    );
  }

  async handle(event: IntegrationEvent | any): Promise<void> {
    const data = event.data || event.payload || event;
    const { orderId, userId } = data;
    if (!orderId || !userId) return;

    const getContactPromise = this.contactPort.getContact
      ? this.contactPort.getContact(userId)
      : (this.contactPort as any).getContactById(userId);

    const [contact, order] = await Promise.all([
      getContactPromise,
      this.orders ? this.orders.findById(orderId) : null,
    ]);

    const recipientEmail = contact?.email;
    if (!recipientEmail) return;

    const recipientName =
      order?.shippingAddress?.recipientName ||
      contact?.displayName ||
      contact?.fullName ||
      'Quý khách';
    const fullAddress = order?.shippingAddress
      ? `${order.shippingAddress.street}, ${order.shippingAddress.wardName}, ${order.shippingAddress.provinceName}`
      : undefined;

    const message = buildOrderShippingEmail({
      to: recipientEmail,
      recipientName,
      appName: this.app?.name || 'Ecom',
      orderId,
      shippingAddress: fullAddress,
      carrier: data.carrier,
      trackingCode: data.trackingCode,
      items: order?.items?.map((i) => ({
        productName: i.productName,
        quantity: i.quantity,
        lineTotal: i.lineTotal,
      })),
      total: order?.total ?? 0,
    });

    await this.emailDispatcher.dispatch(message);
    this.logger.log(
      `Đã gửi email thông báo Đang giao hàng cho đơn #${orderId} -> ${recipientEmail}`,
    );
  }
}
