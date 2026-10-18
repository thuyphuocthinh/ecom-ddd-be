import { Injectable, Logger, Optional } from '@nestjs/common';
import { LRUCache } from 'lru-cache';
import { RedisService } from './redis.service.js';

export interface TieredCacheOptions {
  /** Time-to-live in milliseconds for L1 In-Memory Cache (Default: 5,000ms = 5s) */
  l1TtlMs?: number;
  /** Time-to-live in seconds for L2 Redis Cache (Default: 60s) */
  l2TtlSec?: number;
}

const DEFAULT_L1_MAX_ITEMS = 5000;
const DEFAULT_L1_TTL_MS = 5000; // 5 seconds
const DEFAULT_L2_TTL_SEC = 60; // 60 seconds

/**
 * Multi-tier Cache Service:
 * - L1: Local In-Memory LRU Cache (Node.js V8 Heap) -> Latency < 0.005ms (zero network)
 * - L2: Distributed Redis Cache (Shared across cluster) -> Latency 1-2ms
 * - L3: Database Fetcher (Fallback on double miss with SingleFlight deduplication)
 */
@Injectable()
export class TieredCacheService {
  private readonly logger = new Logger(TieredCacheService.name);
  private readonly l1Cache: LRUCache<string, any>;
  private inFlightRequests = new Map<string, Promise<any>>();

  constructor(@Optional() private readonly redis?: RedisService) {
    this.l1Cache = new LRUCache({
      max: DEFAULT_L1_MAX_ITEMS,
      ttl: DEFAULT_L1_TTL_MS,
    });
  }

  /**
   * Retrieves an item from L1 (In-Memory) or L2 (Redis).
   * Promotes item to L1 upon L2 hit.
   */
  async get<T>(key: string, options?: TieredCacheOptions): Promise<T | null> {
    // 1. Check L1 In-Memory
    const l1Hit = this.l1Cache.get(key) as T | undefined;
    if (l1Hit !== undefined) {
      return l1Hit;
    }

    // 2. Check L2 Redis
    if (this.redis) {
      try {
        const l2Hit = await this.redis.get<T>(key);
        if (l2Hit !== null && l2Hit !== undefined) {
          // Promote to L1
          const l1Ttl = options?.l1TtlMs ?? DEFAULT_L1_TTL_MS;
          this.l1Cache.set(key, l2Hit, { ttl: l1Ttl });
          return l2Hit;
        }
      } catch (error: any) {
        this.logger.warn(`L2 Redis get failed for ${key}: ${error.message}`);
      }
    }

    return null;
  }

  /**
   * Sets value in both L1 (In-Memory) and L2 (Redis).
   */
  async set<T>(
    key: string,
    value: T,
    options?: TieredCacheOptions,
  ): Promise<void> {
    const l1Ttl = options?.l1TtlMs ?? DEFAULT_L1_TTL_MS;
    const l2Ttl = options?.l2TtlSec ?? DEFAULT_L2_TTL_SEC;

    // 1. Save to L1
    this.l1Cache.set(key, value, { ttl: l1Ttl });

    // 2. Save to L2
    if (this.redis) {
      try {
        await this.redis.set(key, value, l2Ttl);
      } catch (error: any) {
        this.logger.warn(`L2 Redis set failed for ${key}: ${error.message}`);
      }
    }
  }

  /**
   * Get or Set with SingleFlight in-memory deduplication.
   * If both L1 and L2 miss, only 1 request executes the fetcher; concurrent callers await the same promise.
   */
  async getOrSet<T>(
    key: string,
    fetcher: () => Promise<T>,
    options?: TieredCacheOptions,
  ): Promise<T> {
    // 1. Try reading from L1 or L2
    const cached = await this.get<T>(key, options);
    if (cached !== null && cached !== undefined) {
      return cached;
    }

    // 2. SingleFlight: coalesce concurrent fetcher executions for the same key
    const existingFlight = this.inFlightRequests.get(key);
    if (existingFlight) {
      return existingFlight as Promise<T>;
    }

    const fetchPromise = (async () => {
      try {
        const freshData = await fetcher();
        if (freshData !== null && freshData !== undefined) {
          await this.set(key, freshData, options);
        }
        return freshData;
      } finally {
        this.inFlightRequests.delete(key);
      }
    })();

    this.inFlightRequests.set(key, fetchPromise);
    return fetchPromise;
  }

  /**
   * Invalidates a key from both L1 and L2.
   */
  async delete(key: string): Promise<void> {
    this.l1Cache.delete(key);
    if (this.redis) {
      try {
        await this.redis.del(key);
      } catch (error: any) {
        this.logger.warn(`L2 Redis delete failed for ${key}: ${error.message}`);
      }
    }
  }

  /**
   * Invalidates multiple keys from both L1 and L2.
   */
  async deleteMany(keys: string[]): Promise<void> {
    for (const key of keys) {
      this.l1Cache.delete(key);
    }
    if (this.redis && keys.length > 0) {
      try {
        const client = this.redis.getClient();
        await client.del(...keys);
      } catch (error: any) {
        this.logger.warn(
          `L2 Redis deleteMany failed for ${keys.length} keys: ${error.message}`,
        );
      }
    }
  }

  /**
   * Clears the entire local L1 In-Memory Cache (useful in tests or hot reloads).
   */
  clearL1(): void {
    this.l1Cache.clear();
  }

  /**
   * Returns current L1 cache size and max bounds.
   */
  getL1Stats(): { size: number; max: number } {
    return {
      size: this.l1Cache.size,
      max: this.l1Cache.max,
    };
  }
}
