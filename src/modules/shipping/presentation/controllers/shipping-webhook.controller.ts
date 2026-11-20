import {
  Controller,
  Post,
  Body,
  Headers,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { RateLimit, buildTTL } from '@/core/index.js';
import { ShippingWebhookService } from '../../application/services/shipping-webhook.service.js';

export interface GhnWebhookPayload {
  OrderCode: string;
  Status: string;
  ClientOrderCode?: string;
  Reason?: string;
  Time?: string;
}

@ApiTags('Shipping')
@Controller('shipping/webhook')
export class ShippingWebhookController {
  constructor(private readonly webhookService: ShippingWebhookService) {}

  @Post('ghn')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ limit: 120, window: buildTTL('MINUTE', 1), key: 'ip' })
  @ApiOperation({ summary: 'Webhook cập nhật trạng thái vận đơn từ GHN' })
  @ApiResponse({ status: 200, description: 'Đã nhận và xử lý sự kiện' })
  @ApiResponse({
    status: 404,
    description: 'Tính năng Webhook chưa được kích hoạt',
  })
  @ApiResponse({ status: 401, description: 'Sai mã xác thực webhook' })
  async handleGhnWebhook(
    @Body() payload: GhnWebhookPayload,
    @Headers('x-ghn-token') tokenHeader?: string,
    @Headers('token') legacyTokenHeader?: string,
    @Query('secret') secretQuery?: string,
  ): Promise<{ received: boolean }> {
    const incomingToken = tokenHeader || legacyTokenHeader || secretQuery;
    return this.webhookService.handleGhnEvent(payload, incomingToken);
  }
}
