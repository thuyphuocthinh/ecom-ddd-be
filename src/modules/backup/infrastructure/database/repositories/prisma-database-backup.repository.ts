import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/core/infrastructure/database/prisma.service.js';
import type {
  IDatabaseBackupRepository,
  FindBackupsQueryOptions,
} from '../../../domain/repositories/database-backup.repository.interface.js';
import { DatabaseBackup } from '../../../domain/entities/database-backup.entity.js';
import {
  Prisma,
  DatabaseBackup as PrismaDatabaseBackup,
  BackupStatus,
} from '@prisma/client';
import {
  parseNumberedPagination,
  toNumberedPageWithTotalPages,
  type NumberedPage,
} from '@/core/index.js';

@Injectable()
export class PrismaDatabaseBackupRepository implements IDatabaseBackupRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<DatabaseBackup | null> {
    const raw: PrismaDatabaseBackup | null =
      await this.prisma.databaseBackup.findUnique({
        where: { id },
      });
    return raw ? this.mapToEntity(raw) : null;
  }

  async findActiveBackup(): Promise<DatabaseBackup | null> {
    const raw = await this.prisma.databaseBackup.findFirst({
      where: { status: BackupStatus.IN_PROGRESS },
      orderBy: { createdAt: 'desc' },
    });
    return raw ? this.mapToEntity(raw) : null;
  }

  async findHangingBackups(thresholdDate: Date): Promise<DatabaseBackup[]> {
    const rawList: PrismaDatabaseBackup[] =
      await this.prisma.databaseBackup.findMany({
        where: {
          status: BackupStatus.IN_PROGRESS,
          createdAt: { lt: thresholdDate },
        },
      });
    return rawList.map((raw) => this.mapToEntity(raw));
  }

  async findMany(
    options: FindBackupsQueryOptions,
  ): Promise<NumberedPage<DatabaseBackup>> {
    const { page, limit, skip } = parseNumberedPagination(options);

    const where: Prisma.DatabaseBackupWhereInput = {};
    if (options.status) where.status = options.status;
    if (options.triggerType) where.triggerType = options.triggerType;

    const [items, total] = await Promise.all([
      this.prisma.databaseBackup.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.databaseBackup.count({ where }),
    ]);

    const entities = items.map((raw: PrismaDatabaseBackup) =>
      this.mapToEntity(raw),
    );
    return toNumberedPageWithTotalPages(entities, { page, limit, total });
  }

  async save(backup: DatabaseBackup): Promise<void> {
    await this.prisma.databaseBackup.upsert({
      where: { id: backup.id },
      create: {
        id: backup.id,
        filename: backup.filename,
        fileSizeBytes: backup.fileSizeBytes,
        checksum: backup.checksum,
        status: backup.status,
        triggerType: backup.triggerType,
        storageDriver: backup.storageDriver,
        storageKey: backup.storageKey,
        errorMessage: backup.errorMessage,
        createdById: backup.createdById,
        notes: backup.notes,
        createdAt: backup.createdAt,
        completedAt: backup.completedAt,
      },
      update: {
        fileSizeBytes: backup.fileSizeBytes,
        checksum: backup.checksum,
        status: backup.status,
        storageKey: backup.storageKey,
        errorMessage: backup.errorMessage,
        completedAt: backup.completedAt,
        notes: backup.notes,
      },
    });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.databaseBackup.delete({
      where: { id },
    });
  }

  private mapToEntity(raw: PrismaDatabaseBackup): DatabaseBackup {
    return DatabaseBackup.reconstruct(
      {
        filename: raw.filename,
        fileSizeBytes: raw.fileSizeBytes,
        checksum: raw.checksum,
        status: raw.status,
        triggerType: raw.triggerType,
        storageDriver: raw.storageDriver,
        storageKey: raw.storageKey,
        errorMessage: raw.errorMessage,
        createdById: raw.createdById,
        notes: raw.notes,
        createdAt: raw.createdAt,
        completedAt: raw.completedAt,
        updatedAt: raw.updatedAt,
      },
      raw.id,
    );
  }
}
