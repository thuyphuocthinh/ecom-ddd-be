import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser, JwtAuthGuard, type ICurrentUser } from '@/core/index.js';
import { ShippingService } from '../../application/services/shipping.service.js';
import { CalculateShippingFeeDto } from '../dtos/calculate-shipping-fee.dto.js';

@ApiTags('Shipping')
@ApiBearerAuth()
@Controller('shipping')
export class ShippingController {
  constructor(private readonly shippingService: ShippingService) {}

  @Post('calculate-fee')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Tính phí giao hàng ước tính tại màn Checkout' })
  @ApiResponse({
    status: 200,
    description: 'Phí giao hàng được tính theo cước GHN',
    schema: {
      type: 'object',
      properties: {
        shippingFee: { type: 'number', example: 35000 },
      },
    },
  })
  async calculateFee(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: CalculateShippingFeeDto,
  ): Promise<{ shippingFee: number }> {
    return this.shippingService.estimateFeeForUser({
      userId: user.id,
      addressId: dto.addressId,
      wardCode: dto.wardCode,
      weightInGrams: dto.weightInGrams,
    });
  }
}
