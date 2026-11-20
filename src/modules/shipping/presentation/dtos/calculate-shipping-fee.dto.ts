import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class CalculateShippingFeeDto {
  @ApiPropertyOptional({
    description: 'ID của địa chỉ đã lưu trong sổ địa chỉ người dùng',
    example: 'd9b2d63d-a232-4751-bb5c-48615b88e100',
  })
  @IsOptional()
  @IsString()
  addressId?: string;

  @ApiPropertyOptional({
    description: 'Mã phường/xã (chuẩn GSO) khi chọn địa chỉ mới',
    example: '26740',
  })
  @IsOptional()
  @IsString()
  wardCode?: string;
}
