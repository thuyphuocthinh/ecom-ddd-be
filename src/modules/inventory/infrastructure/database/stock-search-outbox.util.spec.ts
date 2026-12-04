import { describe, it, expect, vi } from 'vitest';
import {
  bumpCatalogSearchCache,
  enqueueProductSyncForThresholdSkus,
} from './stock-search-outbox.util.js';

describe('enqueueProductSyncForThresholdSkus', () => {
  it('does nothing when no SKUs crossed the 0 <-> > 0 threshold', async () => {
    const tx: any = {
      sku: { findMany: vi.fn() },
      outboxEvent: { createMany: vi.fn() },
    };

    expect(await enqueueProductSyncForThresholdSkus(tx, [])).toBe(false);
    expect(tx.sku.findMany).not.toHaveBeenCalled();
    expect(tx.outboxEvent.createMany).not.toHaveBeenCalled();
  });

  it('writes one product.updated outbox event per affected product', async () => {
    const tx: any = {
      sku: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ productId: 'p1' }, { productId: 'p2' }]),
      },
      outboxEvent: { createMany: vi.fn().mockResolvedValue({ count: 2 }) },
    };

    const enqueued = await enqueueProductSyncForThresholdSkus(tx, [
      's1',
      's2',
      's1',
    ]);

    expect(enqueued).toBe(true);
    expect(tx.sku.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['s1', 's2'] } },
      select: { productId: true },
      distinct: ['productId'],
    });
    expect(tx.outboxEvent.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          type: 'product.updated',
          aggregateId: 'p1',
          payload: { productId: 'p1' },
        }),
        expect.objectContaining({
          type: 'product.updated',
          aggregateId: 'p2',
          payload: { productId: 'p2' },
        }),
      ],
    });
  });

  it('swallows Redis errors on best-effort search cache bump', async () => {
    const redis: any = {
      bumpVersion: vi.fn().mockRejectedValue(new Error('redis down')),
    };

    await expect(bumpCatalogSearchCache(redis)).resolves.toBeUndefined();
  });
});
