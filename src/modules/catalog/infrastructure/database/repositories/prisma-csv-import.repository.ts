import { Injectable } from '@nestjs/common';
import { ImportStatus, Prisma } from '@prisma/client';
import { PrismaService, CsvImportErrorCodes } from '@/core/index.js';
import { CsvImport } from '../../../domain/entities/csv-import.entity.js';
import { ICsvImportRepository } from '../../../domain/repositories/csv-import.repository.interface.js';
import { BatchProcessResult } from '../../../application/strategies/import-strategy.interface.js';
import { CatalogDomainException } from '../../../domain/exceptions/catalog.exception.js';

@Injectable()
export class PrismaCsvImportRepository implements ICsvImportRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<CsvImport | null> {
    const raw = await this.prisma.csvImport.findUnique({ where: { id } });
    if (!raw) return null;
    return CsvImport.reconstitute(
      {
        adminId: raw.adminId,
        resourceType: raw.resourceType,
        filename: raw.filename,
        storagePath: raw.storagePath,
        status: raw.status,
        onRowError: raw.onRowError,
        totalRows: raw.totalRows,
        processedRows: raw.processedRows,
        importedRows: raw.importedRows,
        errorRows: raw.errorRows,
        checkpointRow: raw.checkpointRow,
        version: raw.version,
        errorReportPath: raw.errorReportPath,
        errorMessage: raw.errorMessage,
        createdAt: raw.createdAt,
        updatedAt: raw.updatedAt,
        finishedAt: raw.finishedAt,
      },
      raw.id,
    );
  }

  async save(csvImport: CsvImport): Promise<void> {
    await this.prisma.csvImport.upsert({
      where: { id: csvImport.id },
      create: {
        id: csvImport.id,
        adminId: csvImport.adminId,
        resourceType: csvImport.resourceType,
        filename: csvImport.filename,
        storagePath: csvImport.storagePath,
        status: csvImport.status,
        onRowError: csvImport.onRowError,
        totalRows: csvImport.totalRows,
        processedRows: csvImport.processedRows,
        importedRows: csvImport.importedRows,
        errorRows: csvImport.errorRows,
        checkpointRow: csvImport.checkpointRow,
        version: csvImport.version,
        errorReportPath: csvImport.errorReportPath,
        errorMessage: csvImport.errorMessage,
        finishedAt: csvImport.finishedAt,
      },
      update: {
        status: csvImport.status,
        totalRows: csvImport.totalRows,
        processedRows: csvImport.processedRows,
        importedRows: csvImport.importedRows,
        errorRows: csvImport.errorRows,
        checkpointRow: csvImport.checkpointRow,
        version: csvImport.version,
        errorReportPath: csvImport.errorReportPath,
        errorMessage: csvImport.errorMessage,
        finishedAt: csvImport.finishedAt,
      },
    });
  }

  async commitBatchTransaction(
    csvImport: CsvImport,
    newCheckpointRow: number,
    executeBatchFn: (
      tx: Prisma.TransactionClient,
    ) => Promise<BatchProcessResult>,
  ): Promise<BatchProcessResult> {
    const expectedVersion = csvImport.version;

    return this.prisma.$transaction(
      async (tx) => {
        // 1. Thực thi batch database operations của strategy
        const batchResult = await executeBatchFn(tx);

        // 2. Cập nhật tiến độ của domain entity (tăng version lên 1)
        csvImport.recordBatchProgress({
          processedCount: batchResult.processedCount,
          importedCount: batchResult.importedCount,
          errorCount: batchResult.errorCount,
          checkpointRow: newCheckpointRow,
        });

        // 3. Fencing Token Check: Kiểm tra phiên bản và trạng thái hợp lệ
        const updateResult = await tx.csvImport.updateMany({
          where: {
            id: csvImport.id,
            version: expectedVersion,
            status: ImportStatus.RUNNING,
          },
          data: {
            processedRows: csvImport.processedRows,
            importedRows: csvImport.importedRows,
            errorRows: csvImport.errorRows,
            checkpointRow: csvImport.checkpointRow,
            version: csvImport.version,
          },
        });

        // Nếu count === 0: Worker cũ (Zombie) đã bị vượt mặt bởi worker mới hoặc import đã bị hủy/thay đổi trạng thái
        if (updateResult.count === 0) {
          throw new CatalogDomainException(
            CsvImportErrorCodes.CONCURRENCY_CONFLICT,
            `Zombie worker detected: Import ${csvImport.id} has already been advanced by another worker or cancelled (expected version: ${expectedVersion})`,
          );
        }

        return batchResult;
      },
      {
        timeout: 30000,
      },
    );
  }
}
