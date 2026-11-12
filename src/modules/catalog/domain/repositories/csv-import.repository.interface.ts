import { Prisma } from '@prisma/client';
import { CsvImport } from '../entities/csv-import.entity.js';
import { BatchProcessResult } from '../../application/strategies/import-strategy.interface.js';

export interface ICsvImportRepository {
  findById(id: string): Promise<CsvImport | null>;
  save(csvImport: CsvImport): Promise<void>;
  commitBatchTransaction(
    csvImport: CsvImport,
    newCheckpointRow: number,
    executeBatchFn: (
      tx: Prisma.TransactionClient,
    ) => Promise<BatchProcessResult>,
  ): Promise<BatchProcessResult>;
}
