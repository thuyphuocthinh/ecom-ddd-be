import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { DatabaseBackup } from '../../domain/entities/database-backup.entity.js';
import type { IDatabaseBackupRepository } from '../../domain/repositories/database-backup.repository.interface.js';
import type { IBackupStoragePort } from '../../domain/ports/backup-storage.port.js';
import {
  JOB_QUEUE,
  type IJobQueue,
  DomainException,
  BackupErrorCodes,
  buildTTL,
} from '@/core/index.js';
import { TriggerDatabaseBackupCommand } from './trigger-database-backup.command.js';
import { DATABASE_BACKUP_JOB } from '../jobs/database-backup.job.js';

@Injectable()
@CommandHandler(TriggerDatabaseBackupCommand)
export class TriggerDatabaseBackupHandler
  implements
    ICommandHandler<
      TriggerDatabaseBackupCommand,
      { backupId: string; status: string; filename: string }
    >,
    OnApplicationBootstrap
{
  private readonly logger = new Logger(TriggerDatabaseBackupHandler.name);

  constructor(
    @Inject('IDatabaseBackupRepository')
    private readonly backupRepo: IDatabaseBackupRepository,
    @Inject('IBackupStoragePort')
    private readonly storage: IBackupStoragePort,
    @Inject(JOB_QUEUE)
    private readonly jobs: IJobQueue,
  ) {}

  /**
   * Reconcile on Startup: Tự động đối soát các bản ghi IN_PROGRESS mồ côi nếu server crash
   */
  async onApplicationBootstrap(): Promise<void> {
    const thresholdSeconds = buildTTL('MINUTE', 15);
    const thresholdDate = new Date(Date.now() - thresholdSeconds * 1000);
    const hangingBackups =
      await this.backupRepo.findHangingBackups(thresholdDate);

    for (const backup of hangingBackups) {
      this.logger.warn(
        `Reconciling orphaned backup: ${backup.id} (${backup.filename})`,
      );
      backup.markFailed('Process was interrupted by server restart or timeout');
      await this.backupRepo.save(backup);
    }
  }

  async execute(command: TriggerDatabaseBackupCommand) {
    // 1. Fail-Fast: Chặn ngay nếu đang có bản ghi IN_PROGRESS
    const activeBackup = await this.backupRepo.findActiveBackup();
    if (activeBackup) {
      throw new DomainException(BackupErrorCodes.ALREADY_RUNNING);
    }

    const timestamp = new Date()
      .toISOString()
      .replace(/[-:T.]/g, '')
      .slice(0, 14);
    const filename = `backup-ecom_db-${timestamp}.dump`;

    // 2. Tạo bản ghi ban đầu
    const backup = DatabaseBackup.create({
      filename,
      triggerType: command.triggerType,
      storageDriver: this.storage.driverName,
      createdById: command.createdById,
      notes: command.notes,
    });

    await this.backupRepo.save(backup);
    this.logger.log(`Initialized backup record: ${backup.id} (${filename})`);

    // 3. Đẩy vào Job Queue
    await this.jobs.enqueue(DATABASE_BACKUP_JOB, { backupId: backup.id });

    return {
      backupId: backup.id,
      filename: backup.filename,
      status: backup.status,
    };
  }
}
