import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import {
  JOB_QUEUE,
  defineJob,
  type IJobQueue,
  type JobDefinition,
} from '@/core/index.js';
import { ProcessCsvImportCommand } from '../commands/process-csv-import.command.js';

export interface CsvImportJobData {
  importId: string;
}

/** Job definition: Chạy ngầm import CSV với retry và giới hạn concurrency 2 */
export const CSV_IMPORT: JobDefinition<CsvImportJobData> =
  defineJob<CsvImportJobData>({
    name: 'csv-import',
    retryDelaysMs: [10_000, 30_000],
    concurrency: 2,
  });

/**
 * Job Handler lắng nghe hàng đợi và ủy quyền xử lý trực tiếp cho CommandBus.
 */
@Injectable()
export class CsvImportJobHandler implements OnModuleInit {
  constructor(
    @Inject(JOB_QUEUE) private readonly jobs: IJobQueue,
    private readonly commandBus: CommandBus,
  ) {}

  onModuleInit(): void {
    this.jobs.register(CSV_IMPORT, (data) => this.handle(data));
  }

  async handle(data: CsvImportJobData): Promise<void> {
    await this.commandBus.execute(new ProcessCsvImportCommand(data.importId));
  }
}
