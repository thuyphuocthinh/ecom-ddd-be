import { Module } from '@nestjs/common';
import { GhnShippingGateway } from './infrastructure/gateways/ghn-shipping.gateway.js';
import { ShippingService } from './application/services/shipping.service.js';
import { ShippingController } from './presentation/controllers/shipping.controller.js';
import { SHIPPING_GATEWAY } from './domain/gateways/shipping-gateway.interface.js';

@Module({
  controllers: [ShippingController],
  providers: [
    GhnShippingGateway,
    {
      provide: SHIPPING_GATEWAY,
      useExisting: GhnShippingGateway,
    },
    ShippingService,
  ],
  exports: [ShippingService, GhnShippingGateway, SHIPPING_GATEWAY],
})
export class ShippingModule {}
