import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Logger } from '@nestjs/common';
import { createReadStream, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ImportResourceType, ImportStatus } from '@prisma/client';
import { JOB_QUEUE, type IJobQueue } from '@/core/index.js';
import { ProcessCsvImportCommand } from './process-csv-import.command.js';
import type { ICsvImportRepository } from '../../domain/repositories/csv-import.repository.interface.js';
import { SpuImportStrategy } from '../strategies/spu-import.strategy.js';
import { SkuImportStrategy } from '../strategies/sku-import.strategy.js';
import { VoucherImportStrategy } from '../strategies/voucher-import.strategy.js';
import { IImportStrategy } from '../strategies/import-strategy.interface.js';
import { CsvStreamParser } from '../../infrastructure/csv/csv-stream-parser.js';
import { CsvErrorReporter } from '../../infrastructure/csv/csv-error-reporter.js';
import { PRODUCT_SEARCH_BULK_SYNC } from '../jobs/product-search-bulk-sync.job.js';

@CommandHandler(ProcessCsvImportCommand)
export class ProcessCsvImportHandler implements ICommandHandler<
  ProcessCsvImportCommand,
  void
> {
  private readonly logger = new Logger(ProcessCsvImportHandler.name);

  constructor(
    @Inject('ICsvImportRepository')
    private readonly importRepo: ICsvImportRepository,
    @Inject(JOB_QUEUE)
    private readonly jobs: IJobQueue,
    private readonly spuStrategy: SpuImportStrategy,
    private readonly skuStrategy: SkuImportStrategy,
    private readonly voucherStrategy: VoucherImportStrategy,
  ) {}

  async execute(command: ProcessCsvImportCommand): Promise<void> {
    const { importId } = command;
    const csvImport = await this.importRepo.findById(importId);
    if (!csvImport) {
      this.logger.warn(`CsvImport ${importId} not found, skipping.`);
      return;
    }

    if (
      csvImport.status !== ImportStatus.QUEUED &&
      csvImport.status !== ImportStatus.RUNNING
    ) {
      this.logger.warn(
        `CsvImport ${importId} is already in status ${csvImport.status}, skipping.`,
      );
      return;
    }

    if (!existsSync(csvImport.storagePath)) {
      csvImport.markFailed(`File not found at: ${csvImport.storagePath}`);
      await this.importRepo.save(csvImport);
      return;
    }

    const strategy = this.resolveStrategy(csvImport.resourceType);

    csvImport.startProcessing();
    await this.importRepo.save(csvImport);

    const errorReportPath = join(
      dirname(csvImport.storagePath),
      `errors_${csvImport.id}.csv`,
    );
    const errorReporter = new CsvErrorReporter(errorReportPath);

    try {
      const fileStream = createReadStream(csvImport.storagePath, {
        encoding: 'utf8',
      });

      for await (const chunk of CsvStreamParser.streamBatches(fileStream, {
        batchSize: 500,
        skipRows: csvImport.checkpointRow,
      })) {
        // Transaction commit nguyên tử cho 1 batch 500 dòng
        const batchResult = await this.importRepo.commitBatchTransaction(
          csvImport,
          chunk.endRowNumber,
          async (tx) => {
            return strategy.processBatch(
              tx,
              chunk.batch,
              chunk.startRowNumber,
              csvImport.onRowError,
            );
          },
        );

        if (batchResult.errors.length > 0) {
          errorReporter.writeErrors(batchResult.errors);
        }

        // Bắn job đồng bộ Elasticsearch ngầm cho các sản phẩm bị ảnh hưởng trong batch (Non-blocking)
        if (
          batchResult.affectedProductIds &&
          batchResult.affectedProductIds.length > 0
        ) {
          try {
            await this.jobs.enqueue(PRODUCT_SEARCH_BULK_SYNC, {
              productIds: Array.from(new Set(batchResult.affectedProductIds)),
            });
          } catch (queueErr: any) {
            // Không throw queueErr để tránh làm hỏng transaction CSV Import đã commit an toàn vào DB
            this.logger.warn(
              `Failed to enqueue ES bulk sync job for batch ending at row ${chunk.endRowNumber}: ${queueErr.message}`,
            );
          }
        }
      }

      await errorReporter.close();

      const finalReportPath = csvImport.errorRows > 0 ? errorReportPath : null;
      csvImport.markCompleted(finalReportPath || undefined);
      await this.importRepo.save(csvImport);

      this.logger.log(
        `Completed CsvImport ${importId}: imported=${csvImport.importedRows}, errors=${csvImport.errorRows}`,
      );
    } catch (err: any) {
      this.logger.error(
        `Failed CsvImport ${importId}: ${err.message}`,
        err.stack,
      );
      await errorReporter.close();
      csvImport.markFailed(err.message || 'Worker processing error');
      await this.importRepo.save(csvImport);
      throw err;
    }
  }

  private resolveStrategy(type: ImportResourceType): IImportStrategy {
    switch (type) {
      case ImportResourceType.SPU:
        return this.spuStrategy;
      case ImportResourceType.SKU:
        return this.skuStrategy;
      case ImportResourceType.VOUCHER:
        return this.voucherStrategy;
      default:
        throw new Error(`Unsupported resource type: ${type}`);
    }
  }
}
