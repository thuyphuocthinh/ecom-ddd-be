import { Injectable, Logger } from '@nestjs/common';
import { CACHE, RedisService } from '@/core/index.js';
import type { IRecentlyViewedStore } from '../../domain/index.js';

const KEY = CACHE.CATALOG.KEYS.RECENTLY_VIEWED;
const MAX_ITEMS = CACHE.CATALOG.SETTINGS.RECENTLY_VIEWED_MAX_ITEMS;
const TTL_SECONDS = CACHE.CATALOG.SETTINGS.RECENTLY_VIEWED_TTL;

@Injectable()
export class RedisRecentlyViewedStore implements IRecentlyViewedStore {
  private readonly logger = new Logger(RedisRecentlyViewedStore.name);

  constructor(private readonly redis: RedisService) {}

  async record(userId: string, productId: string): Promise<void> {
    await this.runWithFallback(
      'record',
      async () => {
        const key = KEY(userId);
        await this.redis
          .getClient()
          .multi()
          .zadd(key, Date.now(), productId)
          .zremrangebyrank(key, 0, -(MAX_ITEMS + 1))
          .expire(key, TTL_SECONDS)
          .exec();
      },
      undefined,
    );
  }

  async sync(userId: string, productIds: readonly string[]): Promise<void> {
    const orderedUniqueIds = [...new Set(productIds)].slice(0, MAX_ITEMS);
    if (orderedUniqueIds.length === 0) return;

    await this.runWithFallback(
      'sync',
      async () => {
        const key = KEY(userId);
        const baseScore = Date.now();
        // Strictly descending scores keep orderedUniqueIds[0] at rank 0 under ZREVRANGE.
        const args: (number | string)[] = [];
        for (const [index, productId] of orderedUniqueIds.entries()) {
          args.push(baseScore - index, productId);
        }

        await this.redis
          .getClient()
          .multi()
          .zadd(key, ...args)
          .zremrangebyrank(key, 0, -(MAX_ITEMS + 1))
          .expire(key, TTL_SECONDS)
          .exec();
      },
      undefined,
    );
  }

  async listIds(userId: string, limit: number): Promise<string[]> {
    const cappedLimit = Math.min(Math.max(Math.trunc(limit), 0), MAX_ITEMS);
    if (cappedLimit === 0) return [];

    return this.runWithFallback(
      'listIds',
      () => this.redis.getClient().zrevrange(KEY(userId), 0, cappedLimit - 1),
      [],
    );
  }

  async clear(userId: string): Promise<void> {
    await this.runWithFallback(
      'clear',
      async () => {
        await this.redis.getClient().del(KEY(userId));
      },
      undefined,
    );
  }

  private async runWithFallback<T>(
    operation: string,
    call: () => Promise<T>,
    fallback: T,
  ): Promise<T> {
    try {
      return await call();
    } catch (error) {
      this.logger.warn(
        `RecentlyViewed Redis ${operation} degraded gracefully: ${(error as Error).message}`,
      );
      return fallback;
    }
  }
}
