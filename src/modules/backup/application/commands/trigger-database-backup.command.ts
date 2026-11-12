import { BackupTriggerType } from '@prisma/client';

export class TriggerDatabaseBackupCommand {
  constructor(
    public readonly triggerType: BackupTriggerType,
    public readonly createdById?: string | null,
    public readonly notes?: string | null,
  ) {}
}
