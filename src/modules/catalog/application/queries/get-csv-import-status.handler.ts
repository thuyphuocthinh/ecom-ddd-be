import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject, NotFoundException } from '@nestjs/common';
import { CsvImportErrorCodes } from '@/core/index.js';
import { GetCsvImportStatusQuery } from './get-csv-import-status.query.js';
import { CsvImportStatusResponseDto } from '../../presentation/dtos/admin-import.dto.js';
import type { ICsvImportRepository } from '../../domain/repositories/csv-import.repository.interface.js';

@QueryHandler(GetCsvImportStatusQuery)
export class GetCsvImportStatusHandler implements IQueryHandler<
  GetCsvImportStatusQuery,
  CsvImportStatusResponseDto
> {
  constructor(
    @Inject('ICsvImportRepository')
    private readonly importRepo: ICsvImportRepository,
  ) {}

  async execute(
    query: GetCsvImportStatusQuery,
  ): Promise<CsvImportStatusResponseDto> {
    const csvImport = await this.importRepo.findById(query.id);
    if (!csvImport) {
      throw new NotFoundException(CsvImportErrorCodes.IMPORT_NOT_FOUND);
    }

    return {
      id: csvImport.id,
      adminId: csvImport.adminId,
      resourceType: csvImport.resourceType,
      filename: csvImport.filename,
      status: csvImport.status,
      onRowError: csvImport.onRowError,
      totalRows: csvImport.totalRows,
      processedRows: csvImport.processedRows,
      importedRows: csvImport.importedRows,
      errorRows: csvImport.errorRows,
      progressPercentage: csvImport.progressPercentage,
      checkpointRow: csvImport.checkpointRow,
      errorReportUrl:
        csvImport.errorRows > 0
          ? `/api/v1/admin/imports/${csvImport.id}/errors`
          : null,
      errorMessage: csvImport.errorMessage || null,
      createdAt: csvImport.createdAt,
      finishedAt: csvImport.finishedAt || null,
    };
  }
}
