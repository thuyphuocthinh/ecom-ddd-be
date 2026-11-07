import {
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { EVENT_BUS, type IEventBus } from '@/core/index.js';
import { LockService } from '@/core/infrastructure/redis/lock/lock.service.js';
import { DomainException } from '@/core/domain/exceptions/domain.exception.js';
import { CoreErrorCodes } from '@/core/domain/exceptions/error-codes.js';
import type { ClaimResult, IOutboxStore } from '../../domain/index.js';
import { ordersConfig, type OrdersConfig } from '../../orders.config.js';

// ============================================================================
// HẰNG SỐ CẤU HÌNH LOCK CHO OUTBOX PUBLISHER (SINGLE-ACTIVE PUBLISHER PATTERN)
// ============================================================================
/** Tên lock phân tán dùng chung cho toàn bộ tiến trình xuất bản Outbox */
export const OUTBOX_LOCK_NAME = 'outbox:publisher';

/** Thời gian giữ lock tối đa (phòng trường hợp Pod bị crash đột ngột khi đang gửi) */
export const OUTBOX_LOCK_TTL_MS = 30_000;

/** Thời gian chờ xin lock: 0ms (Non-blocking). Nếu Pod khác đang xử lý, Pod này nhường lượt ngay */
export const OUTBOX_LOCK_WAIT_MS = 0;

/**
 * Sends the events waiting in the outbox to the event bus, and marks them sent. It runs on a timer
 * (`ORDER_OUTBOX_INTERVAL_MS`, 0 switches it off) and never overlaps with itself.
 *
 * Implements 200Lab Bài 07:
 * - Decoupled Network I/O from DB transactions in the store.
 * - Single-Active Publisher via Redis distributed lock: only 1 pod active at a time to prevent
 *   duplicate sends and preserve event ordering (`ORDER BY seq`).
 * - Non-blocking lock acquisition: if another instance is already publishing, this tick yields
 *   gracefully without errors.
 */
@Injectable()
export class OutboxPublisher implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxPublisher.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<unknown> | null = null;

  constructor(
    @Inject('IOutboxStore') private readonly store: IOutboxStore,
    @Inject(EVENT_BUS) private readonly bus: IEventBus,
    private readonly lock: LockService,
    @Inject(ordersConfig.KEY) private readonly config: OrdersConfig,
  ) {}

  onModuleInit(): void {
    if (this.config.outboxIntervalMs <= 0) return;
    this.timer = setInterval(
      () => void this.tick(),
      this.config.outboxIntervalMs,
    );
    // The timer alone must not keep the process alive
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    this.timer = undefined;
    await this.running?.catch(() => undefined);
  }

  /** One round: send up to a batch of unsent events. Guarded by Redis lock. */
  async runOnce(): Promise<ClaimResult> {
    try {
      return await this.lock.run(
        OUTBOX_LOCK_NAME,
        () =>
          this.store.claimBatch(this.config.outboxBatchSize, (row) =>
            this.bus.publish({
              id: row.id,
              name: row.type,
              occurredAt: row.createdAt,
              data: row.payload,
            }),
          ),
        { ttlMs: OUTBOX_LOCK_TTL_MS, waitMs: OUTBOX_LOCK_WAIT_MS },
      );
    } catch (error) {
      if (
        error instanceof DomainException &&
        error.code === CoreErrorCodes.RESOURCE_BUSY.code
      ) {
        // Another instance is holding the publisher lock, skip this tick gracefully
        return { sent: 0, failure: null };
      }
      throw error;
    }
  }

  /** A round from the timer: skipped while the previous one is still going, and never throws. */
  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = this.runOnce()
      .then((result) => {
        if (result.failure) {
          this.logger.warn(
            `Outbox round stopped after ${result.sent} event(s): ${result.failure.message}`,
          );
        }
      })
      .catch((error: Error) => {
        this.logger.error(`Outbox round failed: ${error.message}`);
      })
      .finally(() => {
        this.running = null;
      });
    await this.running;
  }
}
