import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Injectable } from '@nestjs/common';
import type { IDatabaseBackupRepository } from '../../domain/repositories/database-backup.repository.interface.js';
import type { IBackupStoragePort } from '../../domain/ports/backup-storage.port.js';
import { DomainException, BackupErrorCodes } from '@/core/index.js';
import { DeleteDatabaseBackupCommand } from './delete-database-backup.command.js';

@Injectable()
@CommandHandler(DeleteDatabaseBackupCommand)
export class DeleteDatabaseBackupHandler implements ICommandHandler<
  DeleteDatabaseBackupCommand,
  void
> {
  constructor(
    @Inject('IDatabaseBackupRepository')
    private readonly backupRepo: IDatabaseBackupRepository,
    @Inject('IBackupStoragePort')
    private readonly storage: IBackupStoragePort,
  ) {}

  async execute(command: DeleteDatabaseBackupCommand): Promise<void> {
    const backup = await this.backupRepo.findById(command.id);
    if (!backup) {
      throw new DomainException(BackupErrorCodes.NOT_FOUND);
    }

    if (backup.storageKey) {
      await this.storage.delete(backup.storageKey).catch(() => {});
    }

    await this.backupRepo.delete(command.id);
  }
}
