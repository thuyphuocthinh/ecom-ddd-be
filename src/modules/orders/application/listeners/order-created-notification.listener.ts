import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  EVENT_BUS,
  type IEventBus,
  type IntegrationEvent,
} from '@/core/index.js';
import { ORDER_CREATED, type IOrderRepository } from '../../domain/index.js';
import {
  CUSTOMER_CONTACT_PORT,
  type ICustomerContactPort,
} from '../ports/customer-contact.port.js';
import { extractOrderEmailDetails } from '../services/order-email.template.js';
import { OrderMailer } from '../services/order-mailer.service.js';

export const ORDER_NOTIFICATION_CONSUMER = 'orders.notification-worker';

export interface OrderCreatedIntegrationData {
  orderId: string;
  userId: string;
  paymentMethod: string;
  total: number;
  expiresAt?: string;
  items: Array<{ skuId: string; quantity: number; unitPrice: number }>;
}

@Injectable()
export class OrderCreatedNotificationListener implements OnModuleInit {
  private readonly logger = new Logger(OrderCreatedNotificationListener.name);

  constructor(
    @Inject(EVENT_BUS) private readonly bus: IEventBus,
    @Inject(CUSTOMER_CONTACT_PORT)
    private readonly contactPort: ICustomerContactPort,
    private readonly orderMailer: OrderMailer,
    @Optional()
    @Inject('IOrderRepository')
    private readonly orders?: IOrderRepository,
  ) {}

  onModuleInit(): void {
    // Đăng ký nhận message từ RabbitMQ Topic Exchange
    this.bus.subscribe(
      { name: ORDER_NOTIFICATION_CONSUMER, pattern: ORDER_CREATED },
      (event) => this.handle(event),
    );
  }

  async handle(event: IntegrationEvent): Promise<void> {
    const data = event.data as unknown as OrderCreatedIntegrationData;
    if (!data || typeof data !== 'object') return;
    if (typeof data.orderId !== 'string' || !data.orderId) return;
    if (typeof data.userId !== 'string' || !data.userId) return;

    // 1. Lấy thông tin người nhận qua ACL và (nếu có repo) hydrate chi tiết sản phẩm/ảnh/địa chỉ
    const [contact, order] = await Promise.all([
      this.contactPort.getContact(data.userId),
      this.orders
        ? this.orders.findById(data.orderId).catch(() => null)
        : Promise.resolve(null),
    ]);
    if (!contact?.email) {
      this.logger.warn(
        `User ${data.userId} has no valid email; skipped order confirmation email for #${data.orderId}.`,
      );
      return;
    }

    const hydrated = order ? extractOrderEmailDetails(order) : null;

    // 2. Chuyển giao việc gửi email cho Mailer (Irreversible Step sau Pivot Step)
    await this.orderMailer.sendOrderConfirmation({
      toEmail: contact.email,
      recipientName:
        hydrated?.shippingAddress?.recipientName || contact.displayName,
      orderId: data.orderId,
      total: hydrated?.total ?? data.total,
      paymentMethod: hydrated?.paymentMethod ?? data.paymentMethod,
      items:
        hydrated && hydrated.items.length > 0
          ? hydrated.items
          : (data.items ?? []),
      expiresAt: data.expiresAt,
      ...(hydrated?.subtotal !== undefined
        ? { subtotal: hydrated.subtotal }
        : {}),
      ...(hydrated?.discountAmount !== undefined
        ? { discountAmount: hydrated.discountAmount }
        : {}),
      ...(hydrated?.voucherCode ? { voucherCode: hydrated.voucherCode } : {}),
      ...(hydrated?.shippingFee !== undefined
        ? { shippingFee: hydrated.shippingFee }
        : {}),
      ...(hydrated?.shippingAddress
        ? { shippingAddress: hydrated.shippingAddress }
        : {}),
    });
  }
}
