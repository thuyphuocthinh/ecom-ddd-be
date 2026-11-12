import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { BackupStatus, BackupTriggerType } from '@prisma/client';
import { WithNumberedPagination } from '@/core/index.js';

export class BackupListQueryDto extends WithNumberedPagination(class {}) {
  @ApiPropertyOptional({
    enum: BackupStatus,
    description: 'Lọc theo trạng thái sao lưu',
  })
  @IsOptional()
  @IsEnum(BackupStatus)
  status?: BackupStatus;

  @ApiPropertyOptional({
    enum: BackupTriggerType,
    description: 'Lọc theo hình thức kích hoạt',
  })
  @IsOptional()
  @IsEnum(BackupTriggerType)
  triggerType?: BackupTriggerType;
}
