import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { DomainException } from '@/core/domain/exceptions/domain.exception.js';
import { CoreErrorCodes } from '@/core/domain/exceptions/error-codes.js';
import type { IEventBus, IntegrationEvent } from '@/core/index.js';
import type { LockService } from '@/core/infrastructure/redis/lock/lock.service.js';
import type {
  ClaimResult,
  IOutboxStore,
  OutboxRow,
} from '../../domain/index.js';
import type { OrdersConfig } from '../../orders.config.js';
import {
  OutboxPublisher,
  OUTBOX_LOCK_NAME,
  OUTBOX_LOCK_TTL_MS,
  OUTBOX_LOCK_WAIT_MS,
} from './outbox-publisher.service.js';

describe('OutboxPublisher (Unit)', () => {
  let store: IOutboxStore;
  let bus: IEventBus;
  let lock: LockService;
  let config: OrdersConfig;
  let publisher: OutboxPublisher;

  beforeEach(() => {
    store = {
      claimBatch: vi.fn().mockResolvedValue({ sent: 5, failure: null }),
    };
    bus = {
      publish: vi.fn().mockResolvedValue(undefined),
      subscribe: vi.fn(),
    } as unknown as IEventBus;
    lock = {
      run: vi.fn().mockImplementation((_name, work) => work()),
    } as unknown as LockService;
    config = {
      outboxIntervalMs: 1000,
      outboxBatchSize: 50,
      maintenanceIntervalSeconds: 0,
    };
    publisher = new OutboxPublisher(store, bus, lock, config);

    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  describe('runOnce', () => {
    it('acquires the Redis distributed lock with the exact non-blocking parameters', async () => {
      const result = await publisher.runOnce();

      expect(lock.run).toHaveBeenCalledWith(
        OUTBOX_LOCK_NAME,
        expect.any(Function),
        {
          ttlMs: OUTBOX_LOCK_TTL_MS,
          waitMs: OUTBOX_LOCK_WAIT_MS,
        },
      );
      expect(result).toEqual({ sent: 5, failure: null });
      expect(store.claimBatch).toHaveBeenCalledWith(50, expect.any(Function));
    });

    it('maps outbox rows to integration events and publishes via event bus', async () => {
      const publishedEvents: IntegrationEvent[] = [];
      vi.mocked(bus.publish).mockImplementation(async (event) => {
        publishedEvents.push(event);
      });

      vi.mocked(store.claimBatch).mockImplementation(async (_limit, send) => {
        const row: OutboxRow = {
          id: 'evt-123',
          seq: 1n,
          type: 'order.created',
          aggregateId: 'ord-456',
          payload: { orderId: 'ord-456', total: 100 },
          createdAt: new Date('2026-11-07T00:00:00Z'),
        };
        await send(row);
        return { sent: 1, failure: null };
      });

      const result = await publisher.runOnce();

      expect(result).toEqual({ sent: 1, failure: null });
      expect(publishedEvents).toHaveLength(1);
      expect(publishedEvents[0]).toEqual({
        id: 'evt-123',
        name: 'order.created',
        occurredAt: new Date('2026-11-07T00:00:00Z'),
        data: { orderId: 'ord-456', total: 100 },
      });
    });

    it('gracefully yields with { sent: 0, failure: null } when another instance holds the lock', async () => {
      vi.mocked(lock.run).mockRejectedValueOnce(
        new DomainException(CoreErrorCodes.RESOURCE_BUSY),
      );

      const result = await publisher.runOnce();

      expect(result).toEqual({ sent: 0, failure: null });
      expect(store.claimBatch).not.toHaveBeenCalled();
    });

    it('propagates unexpected lock or store errors', async () => {
      vi.mocked(lock.run).mockRejectedValueOnce(
        new Error('Redis connection lost'),
      );

      await expect(publisher.runOnce()).rejects.toThrow(
        'Redis connection lost',
      );
    });
  });

  describe('lifecycle (onModuleInit & onApplicationShutdown)', () => {
    it('starts timer when outboxIntervalMs > 0 and clears on shutdown', async () => {
      vi.useFakeTimers();

      publisher.onModuleInit();
      // Fast forward time to trigger tick
      await vi.advanceTimersByTimeAsync(1000);
      expect(lock.run).toHaveBeenCalledTimes(1);

      await publisher.onApplicationShutdown();
      await vi.advanceTimersByTimeAsync(2000);
      expect(lock.run).toHaveBeenCalledTimes(1); // No further ticks

      vi.useRealTimers();
    });

    it('does not start timer when outboxIntervalMs <= 0', async () => {
      const disabledConfig: OrdersConfig = {
        ...config,
        outboxIntervalMs: 0,
      };
      const disabledPub = new OutboxPublisher(store, bus, lock, disabledConfig);

      vi.useFakeTimers();
      disabledPub.onModuleInit();
      await vi.advanceTimersByTimeAsync(5000);
      expect(lock.run).not.toHaveBeenCalled();
      await disabledPub.onApplicationShutdown();
      vi.useRealTimers();
    });
  });
});
