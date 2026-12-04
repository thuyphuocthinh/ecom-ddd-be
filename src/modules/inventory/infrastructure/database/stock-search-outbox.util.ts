import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { CACHE, type RedisService } from '@/core/index.js';

/**
 * Writes `product.updated` outbox rows inside the active DB transaction only for SKUs whose
 * `onHand` crossed `0 <-> > 0`, keeping Elasticsearch `inStock` accurate without spamming events.
 */
export async function enqueueProductSyncForThresholdSkus(
  tx: Prisma.TransactionClient,
  crossedSkuIds: readonly string[],
): Promise<boolean> {
  if (crossedSkuIds.length === 0) return false;

  const rows = await tx.sku.findMany({
    where: { id: { in: [...new Set(crossedSkuIds)] } },
    select: { productId: true },
    distinct: ['productId'],
  });
  if (rows.length === 0) return false;

  await tx.outboxEvent.createMany({
    data: rows.map(({ productId }) => ({
      id: randomUUID(),
      type: 'product.updated',
      aggregateId: productId,
      payload: { productId } as Prisma.InputJsonValue,
    })),
  });
  return true;
}

/**
 * Invalidates PostgreSQL fallback search cache after a committed stock threshold change.
 * Failures are swallowed because the DB commit already succeeded and TTL.TINY expires shortly.
 */
export async function bumpCatalogSearchCache(
  redis?: RedisService,
): Promise<void> {
  if (!redis) return;
  try {
    await redis.bumpVersion(CACHE.CATALOG.TRACKERS.SEARCH);
  } catch {
    // Best-effort cache invalidation after commit
  }
}
