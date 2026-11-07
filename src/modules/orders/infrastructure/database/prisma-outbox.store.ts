import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/core/index.js';
import type {
  ClaimResult,
  IOutboxStore,
  OutboxRow,
} from '../../domain/index.js';

interface RawOutboxRow {
  id: string;
  seq: bigint | number;
  type: string;
  aggregateId: string;
  payload: unknown;
  createdAt: Date;
}

/**
 * Stores and dispatches outbox events.
 *
 * Implements 200Lab Bài 07: Network I/O (event bus publishing) is decoupled from database
 * transactions. The store uses short, fast queries (fetching unsent events in ~2ms and marking
 * sent events in ~2ms) instead of holding a database transaction open while calling the event bus.
 */
@Injectable()
export class PrismaOutboxStore implements IOutboxStore {
  constructor(private readonly prisma: PrismaService) {}

  /** Phase 1: Fast query to fetch unsent events (connection freed in ~2ms) */
  async fetchUnsent(limit: number): Promise<OutboxRow[]> {
    const rows = await this.prisma.$queryRaw<RawOutboxRow[]>`
      SELECT "id", "seq", "type", "aggregateId", "payload", "createdAt"
      FROM "OutboxEvent"
      WHERE "publishedAt" IS NULL
      ORDER BY "seq"
      LIMIT ${limit}`;

    return rows.map((row) => ({
      id: row.id,
      seq: BigInt(row.seq),
      type: row.type,
      aggregateId: row.aggregateId,
      payload: row.payload,
      createdAt: row.createdAt,
    }));
  }

  /** Phase 3: Fast update to mark published events (connection freed in ~2ms) */
  async markPublished(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.prisma.outboxEvent.updateMany({
      where: { id: { in: ids } },
      data: { publishedAt: new Date() },
    });
  }

  /**
   * Executes a decoupled outbox cycle:
   * 1. Query unsent rows (short DB read, ~2ms)
   * 2. Send each row via `send` callback (completely outside DB transaction)
   * 3. Mark successful rows as published (short DB write, ~2ms)
   */
  async claimBatch(
    limit: number,
    send: (row: OutboxRow) => Promise<void>,
  ): Promise<ClaimResult> {
    const rows = await this.fetchUnsent(limit);
    if (rows.length === 0) return { sent: 0, failure: null };

    const successfulIds: string[] = [];
    let failure: Error | null = null;

    for (const row of rows) {
      try {
        await send(row);
        successfulIds.push(row.id);
      } catch (error) {
        // Event that failed and subsequent ones stay unsent; preceding ones are marked below
        failure = error as Error;
        break;
      }
    }

    await this.markPublished(successfulIds);
    return { sent: successfulIds.length, failure };
  }
}
