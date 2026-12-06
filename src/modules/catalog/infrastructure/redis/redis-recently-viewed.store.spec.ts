import { vi, describe, it, expect, beforeEach } from 'vitest';
import { CACHE } from '@/core/index.js';
import { RedisRecentlyViewedStore } from './redis-recently-viewed.store.js';

describe('RedisRecentlyViewedStore', () => {
  let multiMock: {
    zadd: ReturnType<typeof vi.fn>;
    zremrangebyrank: ReturnType<typeof vi.fn>;
    expire: ReturnType<typeof vi.fn>;
    exec: ReturnType<typeof vi.fn>;
  };
  let clientMock: {
    multi: ReturnType<typeof vi.fn>;
    zrevrange: ReturnType<typeof vi.fn>;
    del: ReturnType<typeof vi.fn>;
  };
  let redisServiceMock: { getClient: ReturnType<typeof vi.fn> };
  let store: RedisRecentlyViewedStore;

  const userId = 'user-123';
  const expectedKey = CACHE.CATALOG.KEYS.RECENTLY_VIEWED(userId);
  const maxItems = CACHE.CATALOG.SETTINGS.RECENTLY_VIEWED_MAX_ITEMS;
  const ttlSeconds = CACHE.CATALOG.SETTINGS.RECENTLY_VIEWED_TTL;

  beforeEach(() => {
    multiMock = {
      zadd: vi.fn(),
      zremrangebyrank: vi.fn(),
      expire: vi.fn(),
      exec: vi.fn().mockResolvedValue([]),
    };
    multiMock.zadd.mockReturnValue(multiMock);
    multiMock.zremrangebyrank.mockReturnValue(multiMock);
    multiMock.expire.mockReturnValue(multiMock);

    clientMock = {
      multi: vi.fn().mockReturnValue(multiMock),
      zrevrange: vi.fn().mockResolvedValue(['p1', 'p2']),
      del: vi.fn().mockResolvedValue(1),
    };

    redisServiceMock = {
      getClient: vi.fn().mockReturnValue(clientMock),
    };

    store = new RedisRecentlyViewedStore(redisServiceMock as any);
  });

  it('record() adds item to sorted set with CACHE key, trims cap, and sets TTL', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);

    await store.record(userId, 'prod-1');

    expect(expectedKey).toBe(
      'ecom:v1:catalog:v1:recently_viewed:user_user-123',
    );
    expect(multiMock.zadd).toHaveBeenCalledWith(
      expectedKey,
      1_700_000_000_000,
      'prod-1',
    );
    expect(multiMock.zremrangebyrank).toHaveBeenCalledWith(
      expectedKey,
      0,
      -(maxItems + 1),
    );
    expect(multiMock.expire).toHaveBeenCalledWith(expectedKey, ttlSeconds);
    expect(multiMock.exec).toHaveBeenCalledTimes(1);
  });

  it('sync() preserves newest-first order with strictly descending scores and skips duplicates', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(5_000_000);

    await store.sync(userId, ['p1', 'p2', 'p1', 'p3']);

    expect(multiMock.zadd).toHaveBeenCalledWith(
      expectedKey,
      5_000_000,
      'p1',
      4_999_999,
      'p2',
      4_999_998,
      'p3',
    );
    expect(multiMock.zremrangebyrank).toHaveBeenCalledWith(
      expectedKey,
      0,
      -(maxItems + 1),
    );
    expect(multiMock.expire).toHaveBeenCalledWith(expectedKey, ttlSeconds);
    expect(multiMock.exec).toHaveBeenCalledTimes(1);
  });

  it('sync() is a no-op when productIds is empty', async () => {
    await store.sync(userId, []);
    expect(clientMock.multi).not.toHaveBeenCalled();
  });

  it('listIds() fetches newest-first slice capped at MAX_ITEMS and short-circuits <= 0', async () => {
    expect(await store.listIds(userId, 0)).toEqual([]);
    expect(clientMock.zrevrange).not.toHaveBeenCalled();

    const result = await store.listIds(userId, 99);
    expect(result).toEqual(['p1', 'p2']);
    expect(clientMock.zrevrange).toHaveBeenCalledWith(
      expectedKey,
      0,
      maxItems - 1,
    );
  });

  it('clear() deletes the user key', async () => {
    await store.clear(userId);
    expect(clientMock.del).toHaveBeenCalledWith(expectedKey);
  });

  it('degrades gracefully when Redis throws on record/sync/listIds/clear', async () => {
    multiMock.exec.mockRejectedValue(new Error('ECONNREFUSED'));
    clientMock.zrevrange.mockRejectedValue(new Error('ECONNREFUSED'));
    clientMock.del.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(store.record(userId, 'p1')).resolves.toBeUndefined();
    await expect(store.sync(userId, ['p1'])).resolves.toBeUndefined();
    await expect(store.listIds(userId, 8)).resolves.toEqual([]);
    await expect(store.clear(userId)).resolves.toBeUndefined();
  });
});
