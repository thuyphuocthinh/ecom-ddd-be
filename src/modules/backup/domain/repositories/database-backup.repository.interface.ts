import { BackupStatus, BackupTriggerType } from '@prisma/client';
import { DatabaseBackup } from '../entities/database-backup.entity.js';
import type { NumberedPage } from '@/core/index.js';

export interface FindBackupsQueryOptions {
  page?: number;
  limit?: number;
  status?: BackupStatus;
  triggerType?: BackupTriggerType;
}

export interface IDatabaseBackupRepository {
  findById(id: string): Promise<DatabaseBackup | null>;
  findActiveBackup(): Promise<DatabaseBackup | null>;
  findHangingBackups(thresholdDate: Date): Promise<DatabaseBackup[]>;
  findMany(
    options: FindBackupsQueryOptions,
  ): Promise<NumberedPage<DatabaseBackup>>;
  save(backup: DatabaseBackup): Promise<void>;
  delete(id: string): Promise<void>;
}
