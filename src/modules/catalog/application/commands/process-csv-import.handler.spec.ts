import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  ImportResourceType,
  ImportStatus,
  OnRowErrorPolicy,
} from '@prisma/client';
import { writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ProcessCsvImportHandler } from './process-csv-import.handler.js';
import { ProcessCsvImportCommand } from './process-csv-import.command.js';
import { PRODUCT_SEARCH_BULK_SYNC } from '../jobs/product-search-bulk-sync.job.js';

describe('ProcessCsvImportHandler - ES Sync & Resilience', () => {
  let mockImportRepo: any;
  let mockJobs: any;
  let mockSpuStrategy: any;
  let mockSkuStrategy: any;
  let mockVoucherStrategy: any;
  let handler: ProcessCsvImportHandler;
  let tempFilePath: string;

  beforeEach(() => {
    tempFilePath = join(tmpdir(), `test_import_${Date.now()}.csv`);
    writeFileSync(
      tempFilePath,
      'name,slug,categoryId\nTest SPU,test-spu,cat_1\n',
    );

    mockImportRepo = {
      findById: vi.fn(),
      save: vi.fn().mockResolvedValue(undefined),
      commitBatchTransaction: vi.fn(),
    };

    mockJobs = {
      enqueue: vi.fn().mockResolvedValue('job_123'),
    };

    mockSpuStrategy = {
      processBatch: vi.fn().mockResolvedValue({
        processedCount: 1,
        importedCount: 1,
        errorCount: 0,
        errors: [],
        affectedProductIds: ['prod_1'],
      }),
    };

    mockSkuStrategy = {
      processBatch: vi.fn(),
    };

    mockVoucherStrategy = {
      processBatch: vi.fn().mockResolvedValue({
        processedCount: 1,
        importedCount: 1,
        errorCount: 0,
        errors: [],
        affectedProductIds: [],
      }),
    };

    handler = new ProcessCsvImportHandler(
      mockImportRepo,
      mockJobs,
      mockSpuStrategy,
      mockSkuStrategy,
      mockVoucherStrategy,
    );
  });

  afterEach(() => {
    if (existsSync(tempFilePath)) {
      unlinkSync(tempFilePath);
    }
  });

  it('enqueues PRODUCT_SEARCH_BULK_SYNC when affectedProductIds are returned', async () => {
    const csvImport = {
      id: 'import_spu_1',
      resourceType: ImportResourceType.SPU,
      status: ImportStatus.QUEUED,
      storagePath: tempFilePath,
      checkpointRow: 0,
      onRowError: OnRowErrorPolicy.SKIP_ROW,
      importedRows: 0,
      errorRows: 0,
      startProcessing: vi.fn(),
      markCompleted: vi.fn(),
      markFailed: vi.fn(),
    };

    mockImportRepo.findById.mockResolvedValue(csvImport);
    mockImportRepo.commitBatchTransaction.mockImplementation(
      async (_import: any, _endRow: any, cb: any) => {
        return cb({});
      },
    );

    await handler.execute(new ProcessCsvImportCommand('import_spu_1'));

    expect(mockJobs.enqueue).toHaveBeenCalledWith(PRODUCT_SEARCH_BULK_SYNC, {
      productIds: ['prod_1'],
    });
    expect(csvImport.markCompleted).toHaveBeenCalled();
  });

  it('remains resilient and completes CSV import even if queue enqueue fails', async () => {
    const csvImport = {
      id: 'import_spu_resilient',
      resourceType: ImportResourceType.SPU,
      status: ImportStatus.QUEUED,
      storagePath: tempFilePath,
      checkpointRow: 0,
      onRowError: OnRowErrorPolicy.SKIP_ROW,
      importedRows: 0,
      errorRows: 0,
      startProcessing: vi.fn(),
      markCompleted: vi.fn(),
      markFailed: vi.fn(),
    };

    mockImportRepo.findById.mockResolvedValue(csvImport);
    mockImportRepo.commitBatchTransaction.mockImplementation(
      async (_import: any, _endRow: any, cb: any) => {
        return cb({});
      },
    );

    // Queue failure (e.g. RabbitMQ connection hiccup)
    mockJobs.enqueue.mockRejectedValue(new Error('RabbitMQ connection lost'));

    await handler.execute(new ProcessCsvImportCommand('import_spu_resilient'));

    // CSV import still marks as completed, unaffected by queue error!
    expect(csvImport.markCompleted).toHaveBeenCalled();
    expect(csvImport.markFailed).not.toHaveBeenCalled();
  });

  it('does not enqueue ES bulk sync when affectedProductIds is empty (e.g. Voucher)', async () => {
    const csvImport = {
      id: 'import_voucher_1',
      resourceType: ImportResourceType.VOUCHER,
      status: ImportStatus.QUEUED,
      storagePath: tempFilePath,
      checkpointRow: 0,
      onRowError: OnRowErrorPolicy.SKIP_ROW,
      importedRows: 0,
      errorRows: 0,
      startProcessing: vi.fn(),
      markCompleted: vi.fn(),
      markFailed: vi.fn(),
    };

    mockImportRepo.findById.mockResolvedValue(csvImport);
    mockImportRepo.commitBatchTransaction.mockImplementation(
      async (_import: any, _endRow: any, cb: any) => {
        return cb({});
      },
    );

    await handler.execute(new ProcessCsvImportCommand('import_voucher_1'));

    expect(mockJobs.enqueue).not.toHaveBeenCalledWith(
      PRODUCT_SEARCH_BULK_SYNC,
      expect.anything(),
    );
    expect(csvImport.markCompleted).toHaveBeenCalled();
  });
});
