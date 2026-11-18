import { Injectable, ConflictException, Logger } from '@nestjs/common';
import { RedisService } from '../redis.service.js';
import {
  IdempotencyRecord,
  IdempotencyStatus,
  IDEMPOTENCY_CONSTANTS,
} from './idempotency.types.js';
import {
  buildIdempotencyKey,
  computeIdempotencyFingerprint,
} from './idempotency-key.util.js';

// Re-export for backwards compatibility
export { computeIdempotencyFingerprint };

@Injectable()
export class IdempotencyService {
  private readonly logger = new Logger(IdempotencyService.name);

  constructor(private readonly redis: RedisService) {}

  /**
   * Thực thi action đảm bảo tính Idempotent.
   * @param idempotencyKey Khóa do client gửi từ header (bỏ trống = bypass)
   * @param requestFingerprint Hash của payload để chống đổi tham số
   * @param action Hàm nghiệp vụ cần thực thi
   * @param scope Namespace cô lập theo nghiệp vụ/user (VD: 'admin:products' hoặc `${userId}:orders`)
   */
  async execute<T>(
    idempotencyKey: string | undefined,
    requestFingerprint: string,
    action: () => Promise<T>,
    scope?: string,
    onReplay?: () => void,
  ): Promise<T> {
    if (!idempotencyKey) return action();

    const key = buildIdempotencyKey(idempotencyKey, scope);

    // 1. Thử claim lock độc quyền (SET NX)
    const claimed = await this.tryClaimLock(key, requestFingerprint);
    if (!claimed) {
      // 2. Không claim được -> Replay kết quả cũ hoặc báo 409 Conflict
      const result = await this.handleExistingRequest<T>(
        key,
        requestFingerprint,
      );
      onReplay?.();
      return result;
    }

    // 3. Thực thi hành động và lưu kết quả
    return this.executeAndRecord(key, requestFingerprint, action);
  }

  // ============================================================
  // CÁC HELPER CHUYÊN TRÁCH (Mỗi hàm làm 1 việc duy nhất)
  // ============================================================

  /**
   * Chiếm lock bằng Redis SET ... NX EX.
   * Nếu Redis lỗi -> Degrade graceful: cho action chạy bình thường.
   */
  private async tryClaimLock(
    key: string,
    fingerprint: string,
  ): Promise<boolean> {
    try {
      const payload: IdempotencyRecord<never> = {
        status: IdempotencyStatus.PROCESSING,
        fingerprint,
      };
      const result = await this.redis
        .getClient()
        .set(
          key,
          JSON.stringify(payload),
          'EX',
          IDEMPOTENCY_CONSTANTS.PROCESSING_TTL_SECONDS,
          'NX',
        );
      return result !== null;
    } catch (err: any) {
      this.logger.warn(
        `Redis error when claiming key ${key}: ${err.message}. Running action unprotected.`,
      );
      return true; // Best-effort fallback
    }
  }

  /**
   * Xử lý khi key đã tồn tại trong Redis: kiểm tra fingerprint & trạng thái
   */
  private async handleExistingRequest<T>(
    key: string,
    fingerprint: string,
  ): Promise<T> {
    const raw = await this.redis.getClient().get(key);
    const existing = raw ? (JSON.parse(raw) as IdempotencyRecord<T>) : null;

    if (existing && existing.fingerprint !== fingerprint) {
      throw new ConflictException(
        'This Idempotency-Key was already used with different request parameters',
      );
    }

    if (existing?.status === IdempotencyStatus.COMPLETED) {
      return existing.response as T;
    }

    throw new ConflictException(
      'A request with this Idempotency-Key is already being processed',
    );
  }

  /**
   * Thực thi action nghiệp vụ:
   * - Thành công: Lưu response (completed) với TTL 24h
   * - Thất bại: Xóa lock (DEL) để client có thể retry ngay lập tức
   */
  private async executeAndRecord<T>(
    key: string,
    fingerprint: string,
    action: () => Promise<T>,
  ): Promise<T> {
    try {
      const response = await action();
      await this.markCompleted(key, fingerprint, response);
      return response;
    } catch (err) {
      await this.redis
        .getClient()
        .del(key)
        .catch(() => undefined);
      throw err;
    }
  }

  /**
   * Đánh dấu hoàn tất vào Redis với status COMPLETED
   */
  private async markCompleted<T>(
    key: string,
    fingerprint: string,
    response: T,
  ): Promise<void> {
    try {
      const payload: IdempotencyRecord<T> = {
        status: IdempotencyStatus.COMPLETED,
        fingerprint,
        response,
      };
      await this.redis
        .getClient()
        .set(
          key,
          JSON.stringify(payload),
          'EX',
          IDEMPOTENCY_CONSTANTS.COMPLETED_TTL_SECONDS,
        );
    } catch (err: any) {
      this.logger.error(
        `Failed to record completion for key ${key}: ${err.message}`,
      );
    }
  }
}
