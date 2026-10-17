import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class PreviewVoucherDto {
  @ApiProperty({
    description:
      'The voucher code (upper or lower case, spaces at the ends are ignored)',
    example: 'GIAM50K',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  code: string;
}

export class VoucherPreviewResponseDto {
  @ApiProperty({ example: 'GIAM50K' }) code: string;
  @ApiProperty({ example: 'Giảm 50 nghìn cho 100 người đầu tiên' })
  name: string;
  @ApiProperty({ enum: ['FIXED_AMOUNT', 'PERCENTAGE'] }) discountType: string;
  @ApiProperty({ example: 50000, description: 'What the voucher takes off' })
  discountAmount: number;
  @ApiProperty({
    example: 320000,
    description:
      'The goods in the cart that can be ordered now, before the discount',
  })
  subtotal: number;
  @ApiProperty({ example: 270000, description: 'What the customer would pay' })
  total: number;
}

export class VoucherListItemResponseDto {
  @ApiProperty({ example: 'GIAM50K' }) code: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ['FIXED_AMOUNT', 'PERCENTAGE'] }) discountType: string;
  @ApiProperty({
    example: 50000,
    description: 'The amount (FIXED_AMOUNT) or the percent (PERCENTAGE)',
  })
  value: number;
  @ApiProperty({ nullable: true, type: Number, example: 100000 }) maxDiscount:
    number | null;
  @ApiProperty({ example: 200000 }) minOrderValue: number;
  @ApiProperty() endsAt: Date;
  @ApiProperty({
    description: 'Whether it can be used on the cart as it is now',
  })
  usable: boolean;
  @ApiProperty({
    nullable: true,
    enum: ['BELOW_MINIMUM', 'NO_DISCOUNT', 'USED_UP', 'USER_LIMIT_REACHED'],
    description: 'Why it cannot be used (null when it can)',
  })
  reason: string | null;
  @ApiProperty({
    nullable: true,
    type: Number,
    description:
      'What it would take off the cart (null when it cannot be used)',
  })
  discountAmount: number | null;
}
