import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  IBackupStoragePort,
  StorageUploadResult,
  StorageDownloadResult,
} from '../../domain/ports/backup-storage.port.js';
import { DomainException, BackupErrorCodes } from '@/core/index.js';

@Injectable()
export class LocalBackupStorageService implements IBackupStoragePort {
  readonly driverName = 'local';
  private readonly logger = new Logger(LocalBackupStorageService.name);
  private readonly storageDir: string;

  constructor(private readonly configService: ConfigService) {
    const rawDir = this.configService.get<string>(
      'BACKUP_LOCAL_STORAGE_DIR',
      './storage/backups',
    );
    this.storageDir = path.resolve(process.cwd(), rawDir);
    if (!fs.existsSync(this.storageDir)) {
      fs.mkdirSync(this.storageDir, { recursive: true });
    }
  }

  async upload(params: {
    tempFilePath: string;
    targetFilename: string;
  }): Promise<StorageUploadResult> {
    const destinationPath = path.join(this.storageDir, params.targetFilename);
    try {
      if (params.tempFilePath !== destinationPath) {
        fs.copyFileSync(params.tempFilePath, destinationPath);
        if (fs.existsSync(params.tempFilePath)) {
          fs.unlinkSync(params.tempFilePath);
        }
      }
      this.logger.log(`Stored backup locally at: ${destinationPath}`);
      return {
        storageDriver: this.driverName,
        storageKey: destinationPath,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      throw new DomainException(
        BackupErrorCodes.STORAGE_FAILED,
        `Local storage copy failed: ${message}`,
      );
    }
  }

  async getDownload(
    storageKey: string,
    filename: string,
  ): Promise<StorageDownloadResult> {
    if (!fs.existsSync(storageKey)) {
      throw new DomainException(
        BackupErrorCodes.NOT_FOUND,
        `File backup local không tồn tại trên đĩa: ${storageKey}`,
      );
    }

    const stats = fs.statSync(storageKey);
    const stream = fs.createReadStream(storageKey);

    return {
      stream,
      filename,
      fileSizeBytes: BigInt(stats.size),
    };
  }

  async delete(storageKey: string): Promise<void> {
    try {
      if (fs.existsSync(storageKey)) {
        fs.unlinkSync(storageKey);
        this.logger.log(`Deleted local backup file: ${storageKey}`);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to delete local backup file: ${message}`);
    }
  }
}
