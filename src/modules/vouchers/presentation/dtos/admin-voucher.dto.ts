import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { NumberedPaginationQueryDto } from '@/core/index.js';
import { VoucherType } from '@prisma/client';
import { VoucherStatus } from '../../domain/index.js';
import type {
  AdminVoucherChanges,
  AdminVoucherFilter,
  AdminVoucherInput,
  AdminVoucherKpis,
  AdminVoucherNotifyResult,
  AdminVoucherView,
} from '../../application/admin-voucher.types.js';

export class AdminListVouchersQueryDto
  extends NumberedPaginationQueryDto
  implements AdminVoucherFilter
{
  @ApiPropertyOptional({
    enum: VoucherStatus,
    description:
      'Filter by voucher status (ACTIVE, UPCOMING, EXPIRED, DISABLED)',
    example: VoucherStatus.ACTIVE,
  })
  @IsOptional()
  @IsEnum(VoucherStatus)
  status?: VoucherStatus;

  @ApiPropertyOptional({
    enum: VoucherType,
    description: 'Filter by discount type (FIXED_AMOUNT, PERCENTAGE)',
  })
  @IsOptional()
  @IsEnum(VoucherType)
  type?: VoucherType;

  @ApiPropertyOptional({
    description: 'Search by voucher code or name',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

export class AdminCreateVoucherDto implements AdminVoucherInput {
  @ApiProperty({
    description: 'Voucher uppercase code (3-20 uppercase alphanumeric)',
    example: 'SUMMER2026',
  })
  @IsNotEmpty()
  @IsString()
  @Matches(/^[A-Z0-9_-]{3,20}$/, {
    message:
      'Code must be 3 to 20 uppercase alphanumeric characters, dashes, or underscores',
  })
  code: string;

  @ApiProperty({
    description: 'Display name for the voucher',
    example: 'Khuyến mãi mùa hè 2026',
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(120)
  name: string;

  @ApiProperty({
    enum: VoucherType,
    description: 'Type of discount: FIXED_AMOUNT (money) or PERCENTAGE (%)',
    example: VoucherType.PERCENTAGE,
  })
  @IsNotEmpty()
  @IsEnum(VoucherType)
  type: VoucherType;

  @ApiProperty({
    description:
      'Discount value: percentage amount (1-100) or fixed amount in VND (> 0)',
    example: 15,
  })
  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  value: number;

  @ApiPropertyOptional({
    description: 'Max discount amount in VND for PERCENTAGE vouchers',
    example: 100000,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  maxDiscount?: number;

  @ApiPropertyOptional({
    description: 'Minimum order value required to apply voucher',
    default: 0,
    example: 200000,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minOrderValue?: number;

  @ApiProperty({
    description: 'Total number of uses across all customers',
    minimum: 1,
    example: 500,
  })
  @IsNotEmpty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  totalLimit: number;

  @ApiPropertyOptional({
    description: 'Number of uses permitted per individual customer',
    default: 1,
    minimum: 1,
    example: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  perUserLimit?: number;

  @ApiProperty({
    description: 'Start date time (ISO 8601 string)',
    example: '2026-10-01T00:00:00Z',
  })
  @IsNotEmpty()
  @IsDateString()
  startsAt: string;

  @ApiProperty({
    description: 'End date time (ISO 8601 string)',
    example: '2026-10-31T23:59:59Z',
  })
  @IsNotEmpty()
  @IsDateString()
  endsAt: string;

  @ApiPropertyOptional({
    description: 'Whether voucher is active',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({
    description: 'Broadcast notification to active customers upon creation',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  notifyCustomers?: boolean;
}

export class AdminUpdateVoucherDto implements AdminVoucherChanges {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ enum: VoucherType })
  @IsOptional()
  @IsEnum(VoucherType)
  type?: VoucherType;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  value?: number;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    description: 'Send null to remove the cap',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  maxDiscount?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minOrderValue?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  totalLimit?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  perUserLimit?: number;

  @ApiPropertyOptional({ description: 'Start date time (ISO 8601 string)' })
  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @ApiPropertyOptional({ description: 'End date time (ISO 8601 string)' })
  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class AdminUpdateVoucherStatusDto {
  @ApiProperty({ description: 'Active status for voucher' })
  @IsNotEmpty()
  @IsBoolean()
  active: boolean;
}

export class AdminVoucherResponseDto implements AdminVoucherView {
  @ApiProperty()
  id: string;

  @ApiProperty()
  code: string;

  @ApiProperty()
  name: string;

  @ApiProperty({ enum: VoucherType })
  discountType: VoucherType;

  @ApiProperty()
  discountValue: number;

  @ApiPropertyOptional({ nullable: true })
  maxDiscountAmount?: number;

  @ApiProperty()
  minOrderValue: number;

  @ApiProperty()
  usageLimit: number;

  @ApiProperty()
  usagePerUser: number;

  @ApiProperty()
  usedCount: number;

  @ApiProperty()
  startDate: string;

  @ApiProperty()
  endDate: string;

  @ApiProperty({ enum: VoucherStatus })
  status: VoucherStatus;

  @ApiProperty({ default: 'ALL' })
  scope: string;

  @ApiProperty()
  createdAt: string;
}

export class AdminVoucherKpisDto implements AdminVoucherKpis {
  @ApiProperty({ description: 'Number of currently active vouchers' })
  activeCount: number;

  @ApiProperty({ description: 'Total number of times vouchers have been used' })
  totalUsedCount: number;

  @ApiProperty({ description: 'Total order revenue associated with vouchers' })
  totalRevenueDriven: number;

  @ApiProperty({
    description: 'Total discount amount granted across all orders',
  })
  totalDiscountAmount: number;
}

export class AdminVoucherNotifyResponseDto implements AdminVoucherNotifyResult {
  @ApiProperty()
  voucherId: string;

  @ApiProperty()
  code: string;

  @ApiProperty({ example: true })
  queued: true;
}
