import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject, Injectable } from '@nestjs/common';
import { BackupStatus } from '@prisma/client';
import type { IDatabaseBackupRepository } from '../../domain/repositories/database-backup.repository.interface.js';
import type { IBackupStoragePort } from '../../domain/ports/backup-storage.port.js';
import { StorageDownloadResult } from '../../domain/ports/backup-storage.port.js';
import { DomainException, BackupErrorCodes } from '@/core/index.js';
import { GetDatabaseBackupByIdQuery } from './get-database-backup-by-id.query.js';

@Injectable()
@QueryHandler(GetDatabaseBackupByIdQuery)
export class GetDatabaseBackupByIdHandler implements IQueryHandler<
  GetDatabaseBackupByIdQuery,
  StorageDownloadResult
> {
  constructor(
    @Inject('IDatabaseBackupRepository')
    private readonly backupRepo: IDatabaseBackupRepository,
    @Inject('IBackupStoragePort')
    private readonly storage: IBackupStoragePort,
  ) {}

  async execute(
    query: GetDatabaseBackupByIdQuery,
  ): Promise<StorageDownloadResult> {
    const backup = await this.backupRepo.findById(query.id);
    if (!backup) {
      throw new DomainException(BackupErrorCodes.NOT_FOUND);
    }

    if (backup.status !== BackupStatus.COMPLETED || !backup.storageKey) {
      throw new DomainException(
        BackupErrorCodes.NOT_COMPLETED,
        `Bản sao lưu chưa hoàn tất hoặc file đã bị mất (Trạng thái hiện tại: ${backup.status})`,
      );
    }

    return this.storage.getDownload(backup.storageKey, backup.filename);
  }
}
