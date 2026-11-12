import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BackupStatus, BackupTriggerType } from '@prisma/client';

export class DatabaseBackupResponseDto {
  @ApiProperty({ description: 'ID định danh duy nhất (Snowflake)' })
  id: string;

  @ApiProperty({ description: 'Tên file sao lưu (.dump)' })
  filename: string;

  @ApiProperty({ description: 'Dung lượng file tính bằng bytes' })
  fileSizeBytes: string;

  @ApiPropertyOptional({ description: 'Mã băm SHA-256 kiểm tra toàn vẹn file' })
  checksum: string | null;

  @ApiProperty({ enum: BackupStatus, description: 'Trạng thái sao lưu' })
  status: BackupStatus;

  @ApiProperty({ enum: BackupTriggerType, description: 'Hình thức kích hoạt' })
  triggerType: BackupTriggerType;

  @ApiProperty({ description: 'Driver lưu trữ (local hoặc r2)' })
  storageDriver: string;

  @ApiPropertyOptional({ description: 'Thông báo lỗi nếu thất bại' })
  errorMessage: string | null;

  @ApiPropertyOptional({ description: 'ID người tạo (nếu kích hoạt thủ công)' })
  createdById: string | null;

  @ApiPropertyOptional({ description: 'Ghi chú thêm' })
  notes: string | null;

  @ApiProperty({ description: 'Thời điểm bắt đầu tạo' })
  createdAt: Date;

  @ApiPropertyOptional({ description: 'Thời điểm hoàn thành' })
  completedAt: Date | null;
}
