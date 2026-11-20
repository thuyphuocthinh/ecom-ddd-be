import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { GhnShippingGateway } from './infrastructure/gateways/ghn-shipping.gateway.js';
import { ShippingService } from './application/services/shipping.service.js';
import { ShippingWebhookService } from './application/services/shipping-webhook.service.js';
import { ShippingController } from './presentation/controllers/shipping.controller.js';
import { ShippingWebhookController } from './presentation/controllers/shipping-webhook.controller.js';
import { SHIPPING_GATEWAY } from './domain/gateways/shipping-gateway.interface.js';

@Module({
  imports: [CqrsModule],
  controllers: [ShippingController, ShippingWebhookController],
  providers: [
    GhnShippingGateway,
    {
      provide: SHIPPING_GATEWAY,
      useExisting: GhnShippingGateway,
    },
    ShippingService,
    ShippingWebhookService,
  ],
  exports: [
    ShippingService,
    ShippingWebhookService,
    GhnShippingGateway,
    SHIPPING_GATEWAY,
  ],
})
export class ShippingModule {}
