import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { NumberedPaginationQueryDto } from '@/core/index.js';
import { OrderStatus, PaymentMethod } from '../../domain/index.js';
import {
  ISO_WITH_ZONE,
  OrderItemResponseDto,
  OrderTimelineResponseDto,
  ShippingAddressResponseDto,
} from './order.dto.js';

export class AdminListOrdersQueryDto extends NumberedPaginationQueryDto {
  @ApiPropertyOptional({
    enum: OrderStatus,
    description: 'Filter by order status',
  })
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @ApiPropertyOptional({
    enum: PaymentMethod,
    description: 'Filter by payment method (ONLINE, COD)',
  })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional({
    description:
      'Filter orders created from this timestamp (ISO 8601 with timezone)',
    example: '2026-10-01T00:00:00+07:00',
  })
  @IsOptional()
  @IsString()
  @Matches(ISO_WITH_ZONE, {
    message: 'createdFrom must be an ISO 8601 time with a time zone',
  })
  createdFrom?: string;

  @ApiPropertyOptional({
    description:
      'Filter orders created until this timestamp (ISO 8601 with timezone)',
    example: '2026-10-31T23:59:59+07:00',
  })
  @IsOptional()
  @IsString()
  @Matches(ISO_WITH_ZONE, {
    message: 'createdTo must be an ISO 8601 time with a time zone',
  })
  createdTo?: string;

  @ApiPropertyOptional({
    description: 'Search by Order ID/Code, recipient name or phone number',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

export class AdminCancelOrderDto {
  @ApiPropertyOptional({
    description: 'Reason for cancelling the order',
    example: 'Khách hàng yêu cầu hủy qua điện thoại',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class AdminOrderItemSummaryDto {
  @ApiProperty({ description: 'ID of the SKU' })
  sku: string;

  @ApiProperty({ description: 'Product name' })
  name: string;

  @ApiProperty({ description: 'Unit price as a number' })
  price: number;

  @ApiProperty({ description: 'Quantity ordered' })
  quantity: number;
}

export class AdminOrderSummaryDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ description: 'First 8 characters of order ID' })
  shortCode: string;

  @ApiPropertyOptional()
  userId?: string;

  @ApiProperty()
  customerName: string;

  @ApiProperty()
  customerPhone: string;

  @ApiProperty()
  shippingAddress: string;

  @ApiProperty({ type: [AdminOrderItemSummaryDto] })
  items: AdminOrderItemSummaryDto[];

  @ApiProperty({ description: 'Total order amount as a number' })
  totalAmount: number;

  @ApiProperty({ enum: PaymentMethod })
  paymentMethod: PaymentMethod;

  @ApiProperty({ enum: OrderStatus })
  status: OrderStatus;

  @ApiProperty({ description: 'ISO 8601 timestamp' })
  createdAt: string;
}

export class AdminCustomerInfoDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  fullName: string;

  @ApiProperty()
  email: string;

  @ApiPropertyOptional()
  phone?: string;
}

export class AdminOrderDetailDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  shortCode: string;

  @ApiProperty()
  userId: string;

  @ApiProperty({ type: AdminCustomerInfoDto })
  customer: AdminCustomerInfoDto;

  @ApiProperty({ enum: OrderStatus })
  status: OrderStatus;

  @ApiProperty({ enum: PaymentMethod })
  paymentMethod: PaymentMethod;

  @ApiProperty({ description: 'Subtotal before discount as number' })
  subtotal: number;

  @ApiProperty({ description: 'Discount amount as number' })
  discountAmount: number;

  @ApiPropertyOptional({ nullable: true, type: String })
  voucherCode: string | null;

  @ApiProperty({ description: 'Final total as number' })
  total: number;

  @ApiProperty({ type: [OrderItemResponseDto] })
  items: OrderItemResponseDto[];

  @ApiProperty({ type: ShippingAddressResponseDto })
  shippingAddress: ShippingAddressResponseDto;

  @ApiPropertyOptional({ nullable: true, type: Date })
  expiresAt: Date | null;

  @ApiProperty({ type: OrderTimelineResponseDto })
  timeline: OrderTimelineResponseDto;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}
