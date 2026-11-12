import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CommandBus } from '@nestjs/cqrs';
import { BackupTriggerType } from '@prisma/client';
import { TriggerDatabaseBackupCommand } from '../../application/commands/trigger-database-backup.command.js';

@Injectable()
export class BackupSchedulerService {
  private readonly logger = new Logger(BackupSchedulerService.name);

  constructor(private readonly commandBus: CommandBus) {}

  /**
   * Tự động sao lưu cơ sở dữ liệu hàng ngày vào lúc 02:00 AM
   */
  @Cron('0 2 * * *')
  async handleCron(): Promise<void> {
    this.logger.log('Triggering scheduled daily database backup (02:00 AM)...');
    try {
      const result = await this.commandBus.execute(
        new TriggerDatabaseBackupCommand(
          BackupTriggerType.SCHEDULED,
          null,
          'Automated daily backup triggered by CronScheduler',
        ),
      );
      this.logger.log(
        `Scheduled backup initiated successfully: ${result.backupId}`,
      );
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Scheduled backup skipped or failed: ${message}`);
    }
  }
}
