import { ConfigService } from '@nestjs/config';
import { IBackupStoragePort } from '../../domain/ports/backup-storage.port.js';
import { LocalBackupStorageService } from './local-backup-storage.service.js';
import { CloudflareR2BackupStorageService } from './cloudflare-r2-backup-storage.service.js';

export function createBackupStorage(
  configService: ConfigService,
  localService: LocalBackupStorageService,
  r2Service: CloudflareR2BackupStorageService,
): IBackupStoragePort {
  const driver = configService.get<string>('BACKUP_STORAGE_DRIVER', 'local');
  if (driver === 'r2') {
    return r2Service;
  }
  return localService;
}
