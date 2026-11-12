import { BackupStatus, BackupTriggerType } from '@prisma/client';

export class GetDatabaseBackupsQuery {
  constructor(
    public readonly page?: number,
    public readonly limit?: number,
    public readonly status?: BackupStatus,
    public readonly triggerType?: BackupTriggerType,
  ) {}
}
