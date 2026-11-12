import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import {
  JOB_QUEUE,
  defineJob,
  type IJobQueue,
  type JobDefinition,
} from '@/core/index.js';
import type { IDatabaseBackupRepository } from '../../domain/repositories/database-backup.repository.interface.js';
import type { IPgDumpExecutorPort } from '../../domain/ports/pg-dump-executor.port.js';
import type { IBackupStoragePort } from '../../domain/ports/backup-storage.port.js';
import { DatabaseBackup } from '../../domain/entities/database-backup.entity.js';

export interface DatabaseBackupJobData {
  backupId: string;
}

export const DATABASE_BACKUP_JOB: JobDefinition<DatabaseBackupJobData> =
  defineJob<DatabaseBackupJobData>({
    name: 'database-backup',
    retryDelaysMs: [], // Không retry mù quáng
    concurrency: 1,
  });

@Injectable()
export class DatabaseBackupJobHandler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseBackupJobHandler.name);
  private activeBackup: DatabaseBackup | null = null;

  constructor(
    @Inject(JOB_QUEUE)
    private readonly jobs: IJobQueue,
    @Inject('IDatabaseBackupRepository')
    private readonly backupRepo: IDatabaseBackupRepository,
    @Inject('IPgDumpExecutorPort')
    private readonly dumpExecutor: IPgDumpExecutorPort,
    @Inject('IBackupStoragePort')
    private readonly storage: IBackupStoragePort,
  ) {}

  onModuleInit(): void {
    this.jobs.register(DATABASE_BACKUP_JOB, (data) => this.handle(data));
  }

  async onModuleDestroy(): Promise<void> {
    if (this.activeBackup) {
      this.logger.warn(
        `Server shutdown: Aborting active dump for ${this.activeBackup.id}...`,
      );
      await this.dumpExecutor.abortCurrentDump();
      this.activeBackup.markFailed('Process aborted due to server shutdown');
      await this.backupRepo.save(this.activeBackup);
      this.activeBackup = null;
    }
  }

  async handle(data: DatabaseBackupJobData): Promise<void> {
    const backup = await this.backupRepo.findById(data.backupId);
    if (!backup) {
      this.logger.error(`Backup record not found for job: ${data.backupId}`);
      return;
    }

    this.activeBackup = backup;
    this.logger.log(
      `Worker processing backup: ${backup.id} (${backup.filename})...`,
    );

    try {
      // 1. Trích xuất qua Docker pg_dump và tính SHA-256
      const dumpResult = await this.dumpExecutor.executeDump(backup.filename);

      // 2. Upload lên Cloudflare R2 / Local Storage
      const uploadResult = await this.storage.upload({
        tempFilePath: dumpResult.tempFilePath,
        targetFilename: backup.filename,
      });

      // 3. Cập nhật thành công
      backup.markCompleted({
        fileSizeBytes: dumpResult.fileSizeBytes,
        checksum: dumpResult.checksum,
        storageKey: uploadResult.storageKey,
      });

      await this.backupRepo.save(backup);
      this.logger.log(`Worker completed backup successfully: ${backup.id}`);
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      const stack = error instanceof Error ? error.stack : undefined;
      backup.markFailed(errorMessage);
      await this.backupRepo.save(backup);
      this.logger.error(
        `Worker backup failed for ${backup.id}: ${errorMessage}`,
        stack,
      );
    } finally {
      this.activeBackup = null;
    }
  }
}
