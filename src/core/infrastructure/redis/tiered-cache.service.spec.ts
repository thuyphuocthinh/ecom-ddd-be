import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TieredCacheService } from './tiered-cache.service.js';
import type { RedisService } from './redis.service.js';

describe('TieredCacheService (L1 LRU + L2 Redis)', () => {
  let redisMock: Partial<RedisService>;
  let tieredCache: TieredCacheService;

  beforeEach(() => {
    redisMock = {
      get: vi.fn(),
      set: vi.fn(),
      del: vi.fn(),
      getClient: vi.fn().mockReturnValue({
        del: vi.fn().mockResolvedValue(1),
      }),
    };
    tieredCache = new TieredCacheService(redisMock as RedisService);
  });

  describe('AC-1: L1 In-Memory Cache Hit', () => {
    it('returns data directly from L1 without calling Redis when key is already in L1', async () => {
      const key = 'test:item:1';
      const value = { id: 1, name: 'Item 1' };

      // Manually populate L1
      await tieredCache.set(key, value, { l1TtlMs: 10000 });

      // Reset Redis spy to ensure it is never called on L1 hit
      vi.clearAllMocks();

      const result = await tieredCache.get(key);

      expect(result).toEqual(value);
      expect(redisMock.get).not.toHaveBeenCalled();
    });
  });

  describe('AC-2: L2 Redis Cache Fallback & Promotion', () => {
    it('fetches from Redis on L1 miss and promotes item into L1 for subsequent calls', async () => {
      const key = 'test:item:2';
      const value = { id: 2, name: 'Item 2' };

      // Simulate L1 Miss, Redis Hit
      vi.mocked(redisMock.get!).mockResolvedValueOnce(value);

      // 1st Call: L1 Miss -> Redis Hit -> Promoted to L1
      const result1 = await tieredCache.get(key);
      expect(result1).toEqual(value);
      expect(redisMock.get).toHaveBeenCalledTimes(1);

      // 2nd Call: Should hit L1 directly (Redis not called again!)
      const result2 = await tieredCache.get(key);
      expect(result2).toEqual(value);
      expect(redisMock.get).toHaveBeenCalledTimes(1); // Still 1!
    });
  });

  describe('AC-3: L3 Database Fallback & Multi-tier Population (getOrSet)', () => {
    it('calls fetcher on double miss and populates both L1 and L2', async () => {
      const key = 'test:item:3';
      const freshData = { id: 3, name: 'Fresh Data' };
      const fetcher = vi.fn().mockResolvedValue(freshData);

      vi.mocked(redisMock.get!).mockResolvedValue(null);

      const result = await tieredCache.getOrSet(key, fetcher, {
        l1TtlMs: 5000,
        l2TtlSec: 60,
      });

      expect(result).toEqual(freshData);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(redisMock.set).toHaveBeenCalledWith(key, freshData, 60);

      // Next call should hit L1 without calling fetcher or Redis
      vi.clearAllMocks();
      const cached = await tieredCache.get(key);
      expect(cached).toEqual(freshData);
      expect(redisMock.get).not.toHaveBeenCalled();
    });

    it('singleflight: coalesces multiple concurrent fetcher calls for the same key into 1 execution', async () => {
      const key = 'test:item:singleflight';
      const freshData = { id: 4, name: 'Singleflight Item' };

      vi.mocked(redisMock.get!).mockResolvedValue(null);

      let executionCount = 0;
      const slowFetcher = vi.fn(async () => {
        executionCount++;
        await new Promise((resolve) => setTimeout(resolve, 30));
        return freshData;
      });

      // 5 concurrent requests for the exact same key
      const results = await Promise.all([
        tieredCache.getOrSet(key, slowFetcher),
        tieredCache.getOrSet(key, slowFetcher),
        tieredCache.getOrSet(key, slowFetcher),
        tieredCache.getOrSet(key, slowFetcher),
        tieredCache.getOrSet(key, slowFetcher),
      ]);

      expect(results).toHaveLength(5);
      for (const res of results) {
        expect(res).toEqual(freshData);
      }
      expect(executionCount).toBe(1); // Executed exactly once!
    });
  });

  describe('AC-4: Invalidation & Memory Bounds', () => {
    it('deletes from both L1 and L2 on delete(key)', async () => {
      const key = 'test:item:del';
      await tieredCache.set(key, { val: 123 });

      await tieredCache.delete(key);

      expect(redisMock.del).toHaveBeenCalledWith(key);
      const afterDel = await tieredCache.get(key);
      expect(afterDel).toBeNull();
    });

    it('clears all L1 items on clearL1()', async () => {
      await tieredCache.set('k1', 'v1');
      await tieredCache.set('k2', 'v2');
      expect(tieredCache.getL1Stats().size).toBe(2);

      tieredCache.clearL1();

      expect(tieredCache.getL1Stats().size).toBe(0);
    });
  });
});
