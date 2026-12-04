import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  EMAIL_DISPATCHER,
  appConfig,
  type AppConfig,
  type IEmailDispatcher,
} from '@/core/index.js';
import {
  buildOrderConfirmationEmail,
  buildOrderShippingEmail,
  buildOrderDeliveredEmail,
  type OrderEmailShippingAddress,
  type OrderItemEmailSnapshot,
} from './order-email.template.js';

export interface SendConfirmationInput {
  toEmail: string;
  recipientName: string;
  orderId: string;
  total: number;
  paymentMethod: string;
  items: OrderItemEmailSnapshot[];
  expiresAt?: string;
  subtotal?: number;
  discountAmount?: number;
  voucherCode?: string | null;
  shippingFee?: number;
  shippingAddress?: OrderEmailShippingAddress;
}

@Injectable()
export class OrderMailer {
  private readonly logger = new Logger(OrderMailer.name);

  constructor(
    @Inject(EMAIL_DISPATCHER) private readonly dispatcher: IEmailDispatcher,
    @Inject(appConfig.KEY) private readonly app: AppConfig,
  ) {}

  async sendOrderConfirmation(input: SendConfirmationInput): Promise<void> {
    const message = buildOrderConfirmationEmail({
      to: input.toEmail,
      recipientName: input.recipientName,
      appName: this.app.name,
      storefrontUrl: this.app.storefrontUrl,
      orderId: input.orderId,
      total: input.total,
      paymentMethod: input.paymentMethod,
      items: input.items,
      expiresAt: input.expiresAt,
      subtotal: input.subtotal,
      discountAmount: input.discountAmount,
      voucherCode: input.voucherCode,
      shippingFee: input.shippingFee,
      shippingAddress: input.shippingAddress,
    });

    await this.dispatcher.dispatch(message);
    this.logger.log(
      `Order confirmation email queued for order #${input.orderId} -> ${input.toEmail}`,
    );
  }

  async sendOrderShipping(input: {
    toEmail: string;
    recipientName: string;
    orderId: string;
    carrier?: string;
    trackingCode?: string;
    shippingAddress?: OrderEmailShippingAddress;
    subtotal?: number;
    discountAmount?: number;
    voucherCode?: string | null;
    shippingFee?: number;
    total?: number;
    paymentMethod?: string;
    items?: OrderItemEmailSnapshot[];
  }): Promise<void> {
    const message = buildOrderShippingEmail({
      to: input.toEmail,
      recipientName: input.recipientName,
      appName: this.app.name,
      storefrontUrl: this.app.storefrontUrl,
      orderId: input.orderId,
      carrier: input.carrier,
      trackingCode: input.trackingCode,
      shippingAddress: input.shippingAddress,
      subtotal: input.subtotal,
      discountAmount: input.discountAmount,
      voucherCode: input.voucherCode,
      shippingFee: input.shippingFee,
      total: input.total,
      paymentMethod: input.paymentMethod,
      items: input.items,
    });

    await this.dispatcher.dispatch(message);
    this.logger.log(
      `Order shipping email queued for order #${input.orderId} -> ${input.toEmail}`,
    );
  }

  async sendOrderDelivered(input: {
    toEmail: string;
    recipientName: string;
    orderId: string;
    shippingAddress?: OrderEmailShippingAddress;
    subtotal?: number;
    discountAmount?: number;
    voucherCode?: string | null;
    shippingFee?: number;
    total?: number;
    paymentMethod?: string;
    items?: OrderItemEmailSnapshot[];
  }): Promise<void> {
    const message = buildOrderDeliveredEmail({
      to: input.toEmail,
      recipientName: input.recipientName,
      appName: this.app.name,
      storefrontUrl: this.app.storefrontUrl,
      orderId: input.orderId,
      shippingAddress: input.shippingAddress,
      subtotal: input.subtotal,
      discountAmount: input.discountAmount,
      voucherCode: input.voucherCode,
      shippingFee: input.shippingFee,
      total: input.total,
      paymentMethod: input.paymentMethod,
      items: input.items,
    });

    await this.dispatcher.dispatch(message);
    this.logger.log(
      `Order delivered email queued for order #${input.orderId} -> ${input.toEmail}`,
    );
  }
}
