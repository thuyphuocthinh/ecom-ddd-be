import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PrismaOrderRepository } from './prisma-order.repository.js';
import type { PrismaService } from '@/core/index.js';
import type { TieredCacheService } from '@/core/infrastructure/redis/tiered-cache.service.js';
import type { RedisService } from '@/core/infrastructure/redis/redis.service.js';
import { CACHE } from '@/core/infrastructure/redis/cache.constants.js';

describe('PrismaOrderRepository - Private Order Caching & Invalidation (AC-2 & AC-3)', () => {
  let repository: PrismaOrderRepository;
  let prismaMock: any;
  let tieredCacheMock: any;
  let redisMock: any;

  const userId = 'user-test-123';

  beforeEach(() => {
    prismaMock = {
      order: {
        findMany: vi.fn().mockResolvedValue([]),
        groupBy: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValue(null),
        findUnique: vi.fn().mockResolvedValue(null),
      },
      $transaction: vi.fn(),
    };

    tieredCacheMock = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue(undefined),
    };

    redisMock = {
      getVersion: vi.fn().mockResolvedValue(1),
      bumpVersion: vi.fn().mockResolvedValue(2),
    };

    repository = new PrismaOrderRepository(
      prismaMock as unknown as PrismaService,
      tieredCacheMock as unknown as TieredCacheService,
      redisMock as unknown as RedisService,
    );
  });

  describe('AC-2: Private Order Caching', () => {
    it('listByUser serves cached page on L1/L2 hit without querying Prisma findMany', async () => {
      const cachedPage = {
        rawRows: [
          {
            id: 'ord-1',
            userId,
            idempotencyKey: 'idem-1',
            paymentMethod: 'ONLINE',
            status: 'PENDING',
            version: 1,
            stockReturnPending: false,
            voucherId: null,
            voucherCode: null,
            discountAmount: 0,
            voucherReturnPending: false,
            total: 1000,
            shippingAddress: { recipientName: 'Test' },
            expiresAt: new Date(),
            createdAt: new Date(),
            updatedAt: new Date(),
            confirmedAt: null,
            shippedAt: null,
            deliveredAt: null,
            cancelledAt: null,
            expiredAt: null,
            items: [],
          },
        ],
        meta: { nextCursor: null, hasMore: false },
      };

      // Mock cache hit
      tieredCacheMock.get.mockResolvedValueOnce(cachedPage);

      const result = await repository.listByUser(userId, 10);

      expect(result).not.toBeNull();
      expect(result?.data).toHaveLength(1);
      expect(result?.data[0].id).toBe('ord-1');
      expect(tieredCacheMock.get).toHaveBeenCalledTimes(1);
      expect(prismaMock.order.findMany).not.toHaveBeenCalled();
    });

    it('countByStatus serves cached counts on L1/L2 hit without running groupBy', async () => {
      const cachedCounts = {
        PENDING: 2,
        PAYMENT_PROCESSING: 0,
        CONFIRMED: 5,
        SHIPPING: 0,
        DELIVERED: 1,
        CANCELLED: 0,
        EXPIRED: 0,
      };

      tieredCacheMock.get.mockResolvedValueOnce(cachedCounts);

      const result = await repository.countByStatus(userId);

      expect(result).toEqual(cachedCounts);
      expect(tieredCacheMock.get).toHaveBeenCalledTimes(1);
      expect(prismaMock.order.groupBy).not.toHaveBeenCalled();
    });
  });

  describe('AC-3: Invalidation via Version Tracker Bump', () => {
    it('create order bumps user order tracker version in Redis', async () => {
      prismaMock.$transaction.mockImplementation(async (cb: any) => {
        const tx = {
          order: { create: vi.fn().mockResolvedValue({}) },
          outboxEvent: { create: vi.fn().mockResolvedValue({}) },
        };
        return cb(tx);
      });

      const fakeOrder: any = {
        id: 'ord-new',
        userId,
        idempotencyKey: 'idem-key',
        paymentMethod: 'COD',
        status: 'CONFIRMED',
        version: 1,
        stockReturnPending: false,
        total: 500,
        shippingAddress: {},
        expiresAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
        items: [],
      };

      await repository.create(fakeOrder, {
        id: 'evt-1',
        eventType: 'order.placed',
        occurredAt: new Date(),
        payload: {},
      } as any);

      expect(redisMock.bumpVersion).toHaveBeenCalledWith(
        CACHE.ORDER.TRACKERS.USER_ORDERS(userId),
      );
    });
  });
});
