import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import {
  JOB_QUEUE,
  defineJob,
  type IJobQueue,
  type JobDefinition,
} from '@/core/index.js';
import { SyncProductsToEsCommand } from '../commands/sync-products-to-es.command.js';

export interface ProductSearchBulkSyncJobData {
  productIds: string[];
}

/**
 * Job definition: Đồng bộ hàng loạt sản phẩm lên ES theo batch
 * - Retry: 10s, 30s, 90s trước khi chuyển vào DLQ
 * - Concurrency: 2 (bảo vệ cluster ES và Connection Pool Postgres)
 * - Delay: 2000ms để gom nhóm nhẹ nếu có các batch liên tiếp
 */
export const PRODUCT_SEARCH_BULK_SYNC: JobDefinition<ProductSearchBulkSyncJobData> =
  defineJob<ProductSearchBulkSyncJobData>({
    name: 'product-search-bulk-sync',
    retryDelaysMs: [10_000, 30_000, 90_000],
    concurrency: 2,
    delayMs: 2_000,
  });

@Injectable()
export class ProductSearchBulkSyncJobHandler implements OnModuleInit {
  constructor(
    @Inject(JOB_QUEUE) private readonly jobs: IJobQueue,
    private readonly commandBus: CommandBus,
  ) {}

  onModuleInit(): void {
    this.jobs.register(PRODUCT_SEARCH_BULK_SYNC, (data) => this.handle(data));
  }

  async handle(data: ProductSearchBulkSyncJobData): Promise<void> {
    if (!data.productIds || data.productIds.length === 0) return;
    await this.commandBus.execute(new SyncProductsToEsCommand(data.productIds));
  }
}
