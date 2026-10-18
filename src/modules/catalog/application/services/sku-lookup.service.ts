import { Inject, Injectable, Optional } from '@nestjs/common';
import { RedisService, CACHE, TTL } from '@/core/index.js';
import type { IProductRepository, SkuLookupItem } from '../../domain/index.js';

/**
 * Many SKUs at once, for other modules (the cart): price, product name, picture and whether the
 * product is still on sale, in one query however many SKUs are asked for.
 *
 * It is an internal reader, not an endpoint, so nothing here checks who is asking: the caller must
 * not show details of a product that is no longer on sale to anyone who should not see them.
 *
 * Employs a cache-aside pattern on Redis (TTL 5 mins) to protect the database from being flooded
 * by read storms during flash sales or heavy checkout load.
 */
@Injectable()
export class SkuLookupService {
  constructor(
    @Inject('IProductRepository')
    private readonly productRepo: IProductRepository,
    @Optional() private readonly redis?: RedisService,
  ) {}

  /** The SKUs that exist, by id. A SKU that does not exist is not in the map. */
  async findMany(skuIds: string[]): Promise<Map<string, SkuLookupItem>> {
    const unique = [...new Set(skuIds)];
    if (unique.length === 0) return new Map();

    const result = new Map<string, SkuLookupItem>();
    const missing: string[] = [];

    // 1. Try Redis cache first if Redis is available
    if (this.redis) {
      try {
        const client = this.redis.getClient();
        const keys = unique.map((id) => CACHE.CATALOG.KEYS.SKU_LOOKUP(id));
        const cached = await client.mget(keys);
        for (let i = 0; i < unique.length; i++) {
          const val = cached[i];
          if (val) {
            try {
              result.set(unique[i], JSON.parse(val));
            } catch {
              missing.push(unique[i]);
            }
          } else {
            missing.push(unique[i]);
          }
        }
      } catch {
        missing.push(...unique);
      }
    } else {
      missing.push(...unique);
    }

    // 2. Fetch missing items from PostgreSQL
    if (missing.length > 0) {
      const dbItems = await this.productRepo.findSkusByIds(missing);
      if (dbItems.length > 0) {
        for (const item of dbItems) {
          result.set(item.skuId, item);
        }

        // Cache in Redis asynchronously
        if (this.redis) {
          try {
            const pipeline = this.redis.getClient().pipeline();
            for (const item of dbItems) {
              pipeline.set(
                CACHE.CATALOG.KEYS.SKU_LOOKUP(item.skuId),
                JSON.stringify(item),
                'EX',
                TTL.SHORT,
              );
            }
            await pipeline.exec();
          } catch {
            // Ignore cache write errors
          }
        }
      }
    }

    return result;
  }
}
