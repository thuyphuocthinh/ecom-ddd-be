import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject, NotFoundException } from '@nestjs/common';
import { createReadStream, existsSync } from 'node:fs';
import { Readable } from 'node:stream';
import { GetCsvImportErrorsQuery } from './get-csv-import-errors.query.js';
import type { ICsvImportRepository } from '../../domain/repositories/csv-import.repository.interface.js';

export interface CsvImportErrorsResult {
  stream: Readable;
  filename: string;
}

@QueryHandler(GetCsvImportErrorsQuery)
export class GetCsvImportErrorsHandler implements IQueryHandler<
  GetCsvImportErrorsQuery,
  CsvImportErrorsResult
> {
  constructor(
    @Inject('ICsvImportRepository')
    private readonly importRepo: ICsvImportRepository,
  ) {}

  async execute(
    query: GetCsvImportErrorsQuery,
  ): Promise<CsvImportErrorsResult> {
    const csvImport = await this.importRepo.findById(query.id);
    if (
      !csvImport ||
      !csvImport.errorReportPath ||
      !existsSync(csvImport.errorReportPath)
    ) {
      throw new NotFoundException(
        'Không tìm thấy file báo cáo lỗi cho phiên import này',
      );
    }

    return {
      stream: createReadStream(csvImport.errorReportPath),
      filename: `errors_${csvImport.id}.csv`,
    };
  }
}
