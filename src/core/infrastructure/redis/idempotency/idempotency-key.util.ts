import { HashUtil } from '../../../utils/hash.util.js';
import { IDEMPOTENCY_CONSTANTS } from './idempotency.types.js';

/**
 * Kiểm tra key hợp lệ (chuỗi 8 - 128 ký tự an toàn)
 */
export function isValidIdempotencyKey(key: unknown): key is string {
  return typeof key === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(key);
}

/**
 * Tạo hash SHA-256 từ request payload bằng cách tái sử dụng HashUtil của dự án
 */
export function computeIdempotencyFingerprint(payload: unknown): string {
  const serialized =
    typeof payload === 'string' ? payload : JSON.stringify(payload);
  return HashUtil.sha256(serialized);
}

/**
 * Xây dựng Redis Key có namespace rõ ràng:
 * - Có scope: `idempotency:admin:catalog:product:req-001`
 * - Không scope: `idempotency:req-001` (tương thích ngược)
 */
export function buildIdempotencyKey(key: string, scope?: string): string {
  return scope
    ? `${IDEMPOTENCY_CONSTANTS.PREFIX}:${scope}:${key}`
    : `${IDEMPOTENCY_CONSTANTS.PREFIX}:${key}`;
}
