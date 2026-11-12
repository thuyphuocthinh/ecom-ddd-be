import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { ConfigService } from '@nestjs/config';
import { DatabaseModule } from '@/core/infrastructure/database/database.module.js';
import { JobQueueModule } from '@/core/infrastructure/messaging/jobs/job-queue.module.js';

// Presentation
import { AdminBackupController } from './presentation/controllers/admin-backup.controller.js';

// Infrastructure
import { PrismaDatabaseBackupRepository } from './infrastructure/database/repositories/prisma-database-backup.repository.js';
import { DockerPgDumpExecutorService } from './infrastructure/executor/docker-pg-dump-executor.service.js';
import { LocalBackupStorageService } from './infrastructure/storage/local-backup-storage.service.js';
import { CloudflareR2BackupStorageService } from './infrastructure/storage/cloudflare-r2-backup-storage.service.js';
import { createBackupStorage } from './infrastructure/storage/backup-storage.factory.js';
import { BackupSchedulerService } from './infrastructure/scheduler/backup-scheduler.service.js';

// Application
import { DatabaseBackupJobHandler } from './application/jobs/database-backup.job.js';
import { TriggerDatabaseBackupHandler } from './application/commands/trigger-database-backup.handler.js';
import { DeleteDatabaseBackupHandler } from './application/commands/delete-database-backup.handler.js';
import { GetDatabaseBackupsHandler } from './application/queries/get-database-backups.handler.js';
import { GetDatabaseBackupByIdHandler } from './application/queries/get-database-backup-by-id.handler.js';

const CommandHandlers = [
  TriggerDatabaseBackupHandler,
  DeleteDatabaseBackupHandler,
];

const QueryHandlers = [GetDatabaseBackupsHandler, GetDatabaseBackupByIdHandler];

@Module({
  imports: [CqrsModule, DatabaseModule, JobQueueModule],
  controllers: [AdminBackupController],
  providers: [
    // Repositories
    {
      provide: 'IDatabaseBackupRepository',
      useClass: PrismaDatabaseBackupRepository,
    },
    // Ports & Adapters
    DockerPgDumpExecutorService,
    {
      provide: 'IPgDumpExecutorPort',
      useExisting: DockerPgDumpExecutorService,
    },
    LocalBackupStorageService,
    CloudflareR2BackupStorageService,
    {
      provide: 'IBackupStoragePort',
      useFactory: createBackupStorage,
      inject: [
        ConfigService,
        LocalBackupStorageService,
        CloudflareR2BackupStorageService,
      ],
    },
    // Worker
    DatabaseBackupJobHandler,
    // CQRS Handlers
    ...CommandHandlers,
    ...QueryHandlers,
    // Scheduler
    BackupSchedulerService,
  ],
  exports: ['IDatabaseBackupRepository'],
})
export class BackupModule {}
