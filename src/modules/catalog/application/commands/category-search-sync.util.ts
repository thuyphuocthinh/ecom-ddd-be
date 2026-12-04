import type { Logger } from '@nestjs/common';
import { CACHE, type IJobQueue, type RedisService } from '@/core/index.js';
import type { IProductRepository } from '../../domain/index.js';
import { PRODUCT_SEARCH_BULK_SYNC } from '../jobs/product-search-bulk-sync.job.js';

const SYNC_BATCH_SIZE = 200;

/**
 * Re-indexes every PUBLISHED product under `categoryPath` in Elasticsearch and invalidates the
 * PostgreSQL search cache after a category rename or tree move. Failures warn without failing
 * the already-committed category command.
 */
export async function syncCategoryBranchProducts(options: {
  categoryPath: string;
  productRepo?: IProductRepository;
  jobs?: IJobQueue;
  redis?: RedisService;
  logger: Logger;
}): Promise<void> {
  const { categoryPath, productRepo, jobs, redis, logger } = options;

  try {
    await redis?.bumpVersion(CACHE.CATALOG.TRACKERS.SEARCH);
  } catch (error) {
    logger.warn(
      `Failed to invalidate catalog search cache for ${categoryPath}: ${(error as Error).message}`,
    );
  }

  if (!productRepo || !jobs) return;

  try {
    const productIds =
      await productRepo.findPublishedIdsByCategoryPath(categoryPath);
    for (let i = 0; i < productIds.length; i += SYNC_BATCH_SIZE) {
      await jobs.enqueue(PRODUCT_SEARCH_BULK_SYNC, {
        productIds: productIds.slice(i, i + SYNC_BATCH_SIZE),
      });
    }
  } catch (error) {
    logger.warn(
      `Failed to enqueue ES sync for category path ${categoryPath}: ${(error as Error).message}`,
    );
  }
}
