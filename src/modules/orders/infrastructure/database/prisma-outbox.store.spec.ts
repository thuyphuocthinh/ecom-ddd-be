import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { PrismaService } from '@/core/index.js';
import type { OutboxRow } from '../../domain/index.js';
import { PrismaOutboxStore } from './prisma-outbox.store.js';

describe('PrismaOutboxStore (Unit)', () => {
  let prisma: PrismaService;
  let store: PrismaOutboxStore;

  beforeEach(() => {
    prisma = {
      $queryRaw: vi.fn(),
      outboxEvent: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
    } as unknown as PrismaService;
    store = new PrismaOutboxStore(prisma);
  });

  describe('fetchUnsent', () => {
    it('queries unsent rows and casts seq to bigint', async () => {
      const mockRawRows = [
        {
          id: 'evt-1',
          seq: 101,
          type: 'order.created',
          aggregateId: 'ord-1',
          payload: { foo: 'bar' },
          createdAt: new Date('2026-11-07T00:00:00Z'),
        },
      ];
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce(mockRawRows);

      const rows = await store.fetchUnsent(10);

      expect(rows).toEqual([
        {
          id: 'evt-1',
          seq: 101n,
          type: 'order.created',
          aggregateId: 'ord-1',
          payload: { foo: 'bar' },
          createdAt: new Date('2026-11-07T00:00:00Z'),
        },
      ]);
    });
  });

  describe('markPublished', () => {
    it('does nothing when ids array is empty', async () => {
      await store.markPublished([]);

      expect(prisma.outboxEvent.updateMany).not.toHaveBeenCalled();
    });

    it('updates publishedAt for provided ids', async () => {
      await store.markPublished(['evt-1', 'evt-2']);

      expect(prisma.outboxEvent.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['evt-1', 'evt-2'] } },
        data: { publishedAt: expect.any(Date) },
      });
    });
  });

  describe('claimBatch (Decoupled execution)', () => {
    it('returns { sent: 0, failure: null } when no unsent rows exist', async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([]);
      const send = vi.fn();

      const result = await store.claimBatch(10, send);

      expect(result).toEqual({ sent: 0, failure: null });
      expect(send).not.toHaveBeenCalled();
      expect(prisma.outboxEvent.updateMany).not.toHaveBeenCalled();
    });

    it('sends all rows and marks all as published when successful', async () => {
      const rawRows = [
        {
          id: 'evt-1',
          seq: 1,
          type: 'order.created',
          aggregateId: 'ord-1',
          payload: {},
          createdAt: new Date(),
        },
        {
          id: 'evt-2',
          seq: 2,
          type: 'order.paid',
          aggregateId: 'ord-1',
          payload: {},
          createdAt: new Date(),
        },
      ];
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce(rawRows);

      const sentRows: OutboxRow[] = [];
      const send = vi.fn().mockImplementation(async (row: OutboxRow) => {
        sentRows.push(row);
      });

      const result = await store.claimBatch(10, send);

      expect(result).toEqual({ sent: 2, failure: null });
      expect(sentRows).toHaveLength(2);
      expect(sentRows.map((r) => r.id)).toEqual(['evt-1', 'evt-2']);
      expect(prisma.outboxEvent.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['evt-1', 'evt-2'] } },
        data: { publishedAt: expect.any(Date) },
      });
    });

    it('handles partial failure: marks preceding successful events and stops without sending remaining', async () => {
      const rawRows = [
        {
          id: 'evt-1',
          seq: 1,
          type: 'order.created',
          aggregateId: 'ord-1',
          payload: {},
          createdAt: new Date(),
        },
        {
          id: 'evt-2',
          seq: 2,
          type: 'order.paid',
          aggregateId: 'ord-1',
          payload: {},
          createdAt: new Date(),
        },
        {
          id: 'evt-3',
          seq: 3,
          type: 'order.shipped',
          aggregateId: 'ord-1',
          payload: {},
          createdAt: new Date(),
        },
      ];
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce(rawRows);

      const networkError = new Error('RabbitMQ connection reset');
      const send = vi.fn().mockImplementation(async (row: OutboxRow) => {
        if (row.id === 'evt-2') {
          throw networkError;
        }
      });

      const result = await store.claimBatch(10, send);

      // Only evt-1 sent before failure
      expect(result).toEqual({ sent: 1, failure: networkError });
      expect(send).toHaveBeenCalledTimes(2); // Attempted evt-1 and evt-2, skipped evt-3
      // Only evt-1 marked published
      expect(prisma.outboxEvent.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['evt-1'] } },
        data: { publishedAt: expect.any(Date) },
      });
    });
  });
});
