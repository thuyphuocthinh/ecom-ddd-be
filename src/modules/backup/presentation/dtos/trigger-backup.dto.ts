import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class TriggerBackupDto {
  @ApiPropertyOptional({
    description: 'Ghi chú cho phiên sao lưu',
    example: 'Sao lưu trước khi nâng cấp hệ thống',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  notes?: string;
}
