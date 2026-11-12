import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject, Injectable } from '@nestjs/common';
import type { IDatabaseBackupRepository } from '../../domain/repositories/database-backup.repository.interface.js';
import type { NumberedPage } from '@/core/index.js';
import { DatabaseBackup } from '../../domain/entities/database-backup.entity.js';
import { GetDatabaseBackupsQuery } from './get-database-backups.query.js';

@Injectable()
@QueryHandler(GetDatabaseBackupsQuery)
export class GetDatabaseBackupsHandler implements IQueryHandler<
  GetDatabaseBackupsQuery,
  NumberedPage<DatabaseBackup>
> {
  constructor(
    @Inject('IDatabaseBackupRepository')
    private readonly backupRepo: IDatabaseBackupRepository,
  ) {}

  async execute(
    query: GetDatabaseBackupsQuery,
  ): Promise<NumberedPage<DatabaseBackup>> {
    return this.backupRepo.findMany({
      page: query.page,
      limit: query.limit,
      status: query.status,
      triggerType: query.triggerType,
    });
  }
}
