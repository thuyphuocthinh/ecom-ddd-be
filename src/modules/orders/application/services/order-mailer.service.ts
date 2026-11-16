import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  EMAIL_DISPATCHER,
  appConfig,
  type AppConfig,
  type IEmailDispatcher,
} from '@/core/index.js';
import {
  buildOrderConfirmationEmail,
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
      orderId: input.orderId,
      total: input.total,
      paymentMethod: input.paymentMethod,
      items: input.items,
      expiresAt: input.expiresAt,
    });

    await this.dispatcher.dispatch(message);
    this.logger.log(
      `Order confirmation email queued for order #${input.orderId} -> ${input.toEmail}`,
    );
  }
}
