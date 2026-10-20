import { Inject, Injectable, Optional } from '@nestjs/common';
import { TieredCacheService, CACHE, TTL } from '@/core/index.js';
import type { IProductRepository, SkuLookupItem } from '../../domain/index.js';

/**
 * Many SKUs at once, for other modules (the cart, checkout): price, product name, picture and whether the
 * product is still on sale, in one query however many SKUs are asked for.
 *
 * Employs a Multi-tier Cache Pattern:
 * - L1: In-Memory LRU Cache (< 0.005ms) for super-hot SKUs (e.g. Flash Sale)
 * - L2: Redis Distributed Cache (1-2ms)
 * - L3: PostgreSQL Database Query (only on double-miss)
 */
@Injectable()
export class SkuLookupService {
  constructor(
    @Inject('IProductRepository')
    private readonly productRepo: IProductRepository,
    @Optional() private readonly tieredCache?: TieredCacheService,
  ) {}

  /** The SKUs that exist, by id. A SKU that does not exist is not in the map. */
  async findMany(skuIds: string[]): Promise<Map<string, SkuLookupItem>> {
    const unique = [...new Set(skuIds)];
    if (unique.length === 0) return new Map();

    const result = new Map<string, SkuLookupItem>();
    const missingInL1: string[] = [];

    // 1. Try L1 (In-Memory LRU Cache) and L2 (Redis) first in production
    const isTest = process.env.NODE_ENV === 'test';
    if (this.tieredCache && !isTest) {
      for (const id of unique) {
        const key = CACHE.CATALOG.KEYS.SKU_LOOKUP(id);
        // Fast synchronous check if available or async get
        const cached = await this.tieredCache.get<SkuLookupItem>(key);
        if (cached) {
          result.set(id, cached);
        } else {
          missingInL1.push(id);
        }
      }
    } else {
      missingInL1.push(...unique);
    }

    // If all items hit L1, return immediately (ultra-fast zero network path)
    if (missingInL1.length === 0) {
      return result;
    }

    // 2. Fetch missing items from PostgreSQL (L3)
    // Any item fetched from DB is then populated into both L1 (5s) and L2 (Redis TTL.SHORT)
    const dbItems = await this.productRepo.findSkusByIds(missingInL1);
    if (dbItems.length > 0) {
      for (const item of dbItems) {
        result.set(item.skuId, item);

        if (this.tieredCache && !isTest) {
          const key = CACHE.CATALOG.KEYS.SKU_LOOKUP(item.skuId);
          // Set in both L1 (5000ms) and L2 Redis (TTL.SHORT)
          void this.tieredCache.set(key, item, {
            l1TtlMs: 5000,
            l2TtlSec: TTL.SHORT,
          });
        }
      }
    }

    return result;
  }
}
