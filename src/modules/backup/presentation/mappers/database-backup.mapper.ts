import { DatabaseBackup } from '../../domain/entities/database-backup.entity.js';
import { DatabaseBackupResponseDto } from '../dtos/database-backup-response.dto.js';
import type { NumberedPage } from '@/core/index.js';

export class DatabaseBackupMapper {
  static toResponseDto(entity: DatabaseBackup): DatabaseBackupResponseDto {
    return {
      id: entity.id,
      filename: entity.filename,
      fileSizeBytes: entity.fileSizeBytes.toString(),
      checksum: entity.checksum,
      status: entity.status,
      triggerType: entity.triggerType,
      storageDriver: entity.storageDriver,
      errorMessage: entity.errorMessage,
      createdById: entity.createdById,
      notes: entity.notes,
      createdAt: entity.createdAt,
      completedAt: entity.completedAt,
    };
  }

  static toNumberedResponseDto(
    page: NumberedPage<DatabaseBackup>,
  ): NumberedPage<DatabaseBackupResponseDto> {
    return {
      data: page.data.map((item) => this.toResponseDto(item)),
      meta: page.meta,
    };
  }
}
