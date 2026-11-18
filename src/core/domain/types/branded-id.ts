import { DomainException } from '../exceptions/domain.exception.js';
import { CoreErrorCodes } from '../exceptions/error-codes.js';

/**
 * Symbol bí mật dùng làm Brand Tag ở Compile-time.
 * Không bị export ra ngoài để tránh việc tự ý gán nhãn thủ công từ bên ngoài module.
 */
declare const __brand: unique symbol;

/**
 * Generic Branded Type helper.
 * Khi biên dịch ra JavaScript, thuộc tính `[__brand]` biến mất 100%, không tốn tài nguyên runtime.
 */
export type Brand<T, B extends string> = T & { readonly [__brand]: B };

// ============================================================================
// DOMAIN BRANDED TYPES
// ============================================================================

/** Định danh đơn hàng (chuỗi UUIDv4 hoặc UUIDv7) */
export type OrderId = Brand<string, 'OrderId'>;

/** Định danh người dùng (chuỗi UUID) */
export type UserId = Brand<string, 'UserId'>;

/** Mã định danh biến thể sản phẩm / SKU (chuỗi viết hoa, số và gạch ngang) */
export type SkuCode = Brand<string, 'SkuCode'>;

// Regex kiểm tra UUID định dạng chuẩn 8-4-4-4-12 hex (tương thích toàn diện PostgreSQL UUID)
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Regex chuẩn kiểm tra SkuCode
const SKU_CODE_REGEX = /^[A-Z0-9_-]{3,100}$/;

// ============================================================================
// SMART CONSTRUCTORS / TYPE GUARDS (Kiểm tra hợp lệ trước khi đúc kiểu)
// ============================================================================

/**
 * Chuyển đổi an toàn chuỗi string sang OrderId.
 * @throws DomainException (VALIDATION_ERROR) nếu định dạng UUID không hợp lệ.
 */
export function toOrderId(raw: string): OrderId {
  if (!raw || typeof raw !== 'string' || !UUID_REGEX.test(raw.trim())) {
    throw new DomainException(
      CoreErrorCodes.VALIDATION_ERROR,
      `Mã đơn hàng không hợp lệ (yêu cầu định dạng UUID): "${raw}"`,
    );
  }
  return raw.trim() as OrderId;
}

/**
 * Chuyển đổi an toàn chuỗi string sang UserId.
 * @throws DomainException (VALIDATION_ERROR) nếu định dạng UUID không hợp lệ.
 */
export function toUserId(raw: string): UserId {
  if (!raw || typeof raw !== 'string' || !UUID_REGEX.test(raw.trim())) {
    throw new DomainException(
      CoreErrorCodes.VALIDATION_ERROR,
      `Mã người dùng không hợp lệ (yêu cầu định dạng UUID): "${raw}"`,
    );
  }
  return raw.trim() as UserId;
}

/**
 * Chuyển đổi an toàn chuỗi string sang SkuCode.
 * @throws DomainException (VALIDATION_ERROR) nếu định dạng SKU không hợp lệ.
 */
export function toSkuCode(raw: string): SkuCode {
  const normalized = raw ? raw.trim().toUpperCase() : '';
  if (!normalized || !SKU_CODE_REGEX.test(normalized)) {
    throw new DomainException(
      CoreErrorCodes.VALIDATION_ERROR,
      `Mã SKU không hợp lệ: "${raw}"`,
    );
  }
  return normalized as SkuCode;
}
