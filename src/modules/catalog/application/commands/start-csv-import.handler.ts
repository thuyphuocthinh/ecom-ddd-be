import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import {
  BadRequestException,
  UnprocessableEntityException,
  Inject,
} from '@nestjs/common';
import { Readable } from 'node:stream';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  JOB_QUEUE,
  type IJobQueue,
  snowflake,
  CsvImportErrorCodes,
} from '@/core/index.js';
import { ImportResourceType } from '@prisma/client';
import { StartCsvImportCommand } from './start-csv-import.command.js';
import { CsvImportAcceptedResponseDto } from '../../presentation/dtos/admin-import.dto.js';
import type { ICsvImportRepository } from '../../domain/repositories/csv-import.repository.interface.js';
import { CsvImport } from '../../domain/entities/csv-import.entity.js';
import { SpuImportStrategy } from '../strategies/spu-import.strategy.js';
import { SkuImportStrategy } from '../strategies/sku-import.strategy.js';
import { VoucherImportStrategy } from '../strategies/voucher-import.strategy.js';
import { IImportStrategy } from '../strategies/import-strategy.interface.js';
import { CsvStreamParser } from '../../infrastructure/csv/csv-stream-parser.js';
import { CSV_IMPORT } from '../jobs/csv-import.job.js';

@CommandHandler(StartCsvImportCommand)
export class StartCsvImportHandler implements ICommandHandler<
  StartCsvImportCommand,
  CsvImportAcceptedResponseDto
> {
  private readonly uploadDir = join(process.cwd(), 'temp', 'imports');

  constructor(
    @Inject(JOB_QUEUE) private readonly jobs: IJobQueue,
    @Inject('ICsvImportRepository')
    private readonly importRepo: ICsvImportRepository,
    private readonly spuStrategy: SpuImportStrategy,
    private readonly skuStrategy: SkuImportStrategy,
    private readonly voucherStrategy: VoucherImportStrategy,
  ) {
    if (!existsSync(this.uploadDir)) {
      mkdirSync(this.uploadDir, { recursive: true });
    }
  }

  async execute(
    command: StartCsvImportCommand,
  ): Promise<CsvImportAcceptedResponseDto> {
    const { adminId, resourceTypeRaw, filename, buffer, onRowError } = command;

    const validTypes = Object.values(ImportResourceType);
    const resourceType = resourceTypeRaw?.toUpperCase() as ImportResourceType;
    if (!validTypes.includes(resourceType)) {
      throw new BadRequestException({
        ...CsvImportErrorCodes.INVALID_RESOURCE_TYPE,
        detail: `Resource type must be one of: ${validTypes.join(', ')}`,
      });
    }

    if (!buffer || buffer.length === 0 || !filename) {
      throw new BadRequestException(CsvImportErrorCodes.EMPTY_FILE);
    }

    const strategy = this.resolveStrategy(resourceType);

    // Fast Header Validation (< 100ms)
    const headerCheck = await CsvStreamParser.fastValidateHeaders(
      Readable.from(buffer),
      strategy.requiredHeaders,
    );

    if (!headerCheck.isValid) {
      throw new UnprocessableEntityException({
        code: CsvImportErrorCodes.MISSING_REQUIRED_HEADERS.code,
        message: CsvImportErrorCodes.MISSING_REQUIRED_HEADERS.message,
        errors: {
          missingHeaders: headerCheck.missingHeaders,
          detectedHeaders: headerCheck.detectedHeaders,
        },
      });
    }

    const importId = snowflake.nextId();
    const safeFilename = `${importId}_${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const storagePath = join(this.uploadDir, safeFilename);
    writeFileSync(storagePath, buffer);

    const csvImport = CsvImport.create(
      {
        adminId,
        resourceType,
        filename,
        storagePath,
        onRowError: onRowError || 'SKIP_ROW',
      },
      importId,
    );
    await this.importRepo.save(csvImport);

    // Enqueue vào background job
    await this.jobs.enqueue(CSV_IMPORT, { importId });

    const statusUrl = `/api/v1/admin/imports/${importId}`;
    return {
      id: importId,
      resourceType,
      status: csvImport.status,
      message: 'File CSV hợp lệ và đã được đưa vào hàng đợi xử lý ngầm',
      statusUrl,
      retryAfterSeconds: 5,
    };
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
        throw new BadRequestException(
          CsvImportErrorCodes.INVALID_RESOURCE_TYPE,
        );
    }
  }
}
