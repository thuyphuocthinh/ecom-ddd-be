import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RedisService } from './redis.service.js';

vi.mock('ioredis', () => {
  return {
    Redis: class {
      get = vi.fn();
      set = vi.fn();
      del = vi.fn();
      exists = vi.fn();
      ping = vi.fn().mockResolvedValue('PONG');
      quit = vi.fn().mockResolvedValue('OK');
    },
  };
});

describe('RedisService - getOrSetDetail & getOrSetNullableDetail falsy checks', () => {
  let redisService: RedisService;
  let mockClient: any;

  beforeEach(() => {
    redisService = new RedisService();
    mockClient = (redisService as any).redisClient;
  });

  describe('getOrSetDetail', () => {
    it('returns cached 0 without calling fetcher', async () => {
      vi.spyOn(redisService, 'get').mockResolvedValueOnce(0);
      const fetcher = vi.fn().mockResolvedValue(100);

      const result = await redisService.getOrSetDetail(
        'key:count',
        60,
        fetcher,
      );

      expect(result).toBe(0);
      expect(fetcher).not.toHaveBeenCalled();
    });

    it('returns cached false without calling fetcher', async () => {
      vi.spyOn(redisService, 'get').mockResolvedValueOnce(false);
      const fetcher = vi.fn().mockResolvedValue(true);

      const result = await redisService.getOrSetDetail('key:flag', 60, fetcher);

      expect(result).toBe(false);
      expect(fetcher).not.toHaveBeenCalled();
    });

    it('caches and returns 0 when fetcher resolves to 0', async () => {
      vi.spyOn(redisService, 'get').mockResolvedValueOnce(null);
      const setSpy = vi.spyOn(redisService, 'set').mockResolvedValueOnce();
      const fetcher = vi.fn().mockResolvedValue(0);

      const result = await redisService.getOrSetDetail(
        'key:count',
        60,
        fetcher,
      );

      expect(result).toBe(0);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(setSpy).toHaveBeenCalledWith('key:count', 0, 60);
    });

    it('caches and returns false when fetcher resolves to false', async () => {
      vi.spyOn(redisService, 'get').mockResolvedValueOnce(null);
      const setSpy = vi.spyOn(redisService, 'set').mockResolvedValueOnce();
      const fetcher = vi.fn().mockResolvedValue(false);

      const result = await redisService.getOrSetDetail('key:flag', 60, fetcher);

      expect(result).toBe(false);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(setSpy).toHaveBeenCalledWith('key:flag', false, 60);
    });
  });

  describe('getOrSetNullableDetail', () => {
    it('returns cached 0 without calling fetcher', async () => {
      mockClient.get.mockResolvedValueOnce('0');
      const fetcher = vi.fn().mockResolvedValue(100);

      const result = await redisService.getOrSetNullableDetail(
        'key:qty',
        60,
        fetcher,
      );

      expect(result).toBe(0);
      expect(fetcher).not.toHaveBeenCalled();
    });

    it('returns cached false without calling fetcher', async () => {
      mockClient.get.mockResolvedValueOnce('false');
      const fetcher = vi.fn().mockResolvedValue(true);

      const result = await redisService.getOrSetNullableDetail(
        'key:active',
        60,
        fetcher,
      );

      expect(result).toBe(false);
      expect(fetcher).not.toHaveBeenCalled();
    });

    it('returns null when sentinel is cached without calling fetcher', async () => {
      mockClient.get.mockResolvedValueOnce('__NULL_CACHE_SENTINEL__');
      const fetcher = vi.fn().mockResolvedValue({ id: 1 });

      const result = await redisService.getOrSetNullableDetail(
        'key:null',
        60,
        fetcher,
      );

      expect(result).toBeNull();
      expect(fetcher).not.toHaveBeenCalled();
    });

    it('caches sentinel when fetcher returns null', async () => {
      mockClient.get.mockResolvedValueOnce(null);
      const fetcher = vi.fn().mockResolvedValue(null);

      const result = await redisService.getOrSetNullableDetail(
        'key:missing',
        60,
        fetcher,
      );

      expect(result).toBeNull();
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(mockClient.set).toHaveBeenCalledWith(
        'key:missing',
        '__NULL_CACHE_SENTINEL__',
        'EX',
        expect.any(Number),
      );
    });
  });
});
