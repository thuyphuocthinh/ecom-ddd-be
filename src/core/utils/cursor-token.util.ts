import { createHmac, timingSafeEqual } from 'node:crypto';
import type {
  CursorPayload,
  CursorAnchor,
  ParsedCursor,
} from '../domain/types/cursor-token.js';
import { CURSOR_MAX_AGE_MS } from '../domain/types/cursor-token.js';
import type { CursorPage } from '../domain/types/cursor-page.js';
import { DomainException } from '../domain/exceptions/domain.exception.js';
import { CoreErrorCodes } from '../domain/exceptions/error-codes.js';

const DEFAULT_SECRET =
  process.env.CURSOR_SECRET ||
  process.env.JWT_SECRET ||
  'ecom-cursor-opaque-secret-key-32b-defensive';

export interface DecodeCursorOptions {
  expectedFilterHash?: string;
  maxAgeMs?: number;
  secretKey?: string;
}

/**
 * Tiện ích mã hóa và giải mã Opaque Cursor Token
 * Tuân thủ quy chuẩn bảo mật và Clean Architecture (đặt tại core/utils tương tự HashUtil)
 */
export class CursorTokenUtil {
  /**
   * Tính toán hash 8 ký tự đại diện cho bộ lọc để chống việc tráo đổi filter giữa các trang
   */
  static computeFilterHash(
    filter: object = {},
    secretKey = DEFAULT_SECRET,
  ): string {
    const sortedEntries = Object.entries(filter)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .sort(([a], [b]) => a.localeCompare(b));

    if (sortedEntries.length === 0) {
      return '';
    }

    const serialized = JSON.stringify(sortedEntries);
    return createHmac('sha256', secretKey)
      .update(serialized)
      .digest('hex')
      .slice(0, 8);
  }

  /**
   * Đóng gói con trỏ thành Opaque Token dạng: `<base64url(payload)>.<signature>`
   */
  static encode<TId = string>(
    payload: Omit<CursorPayload<TId>, 'issuedAt'>,
    secretKey = DEFAULT_SECRET,
  ): string {
    const fullPayload: CursorPayload<TId> = {
      ...payload,
      issuedAt: Date.now(),
    };

    const payloadB64 = Buffer.from(
      JSON.stringify(fullPayload),
      'utf8',
    ).toString('base64url');
    const signature = createHmac('sha256', secretKey)
      .update(payloadB64)
      .digest('base64url');

    return `${payloadB64}.${signature}`;
  }

  /**
   * Giải mã và thẩm định chữ ký HMAC, hạn dùng TTL và bộ lọc ràng buộc
   * @throws DomainException (VALIDATION_ERROR) nếu token không hợp lệ
   */
  static decode<TId = string>(
    token: string,
    options?: DecodeCursorOptions,
  ): CursorPayload<TId> {
    const secretKey = options?.secretKey || DEFAULT_SECRET;
    const maxAgeMs = options?.maxAgeMs ?? CURSOR_MAX_AGE_MS;

    if (!token || typeof token !== 'string') {
      throw new DomainException(
        CoreErrorCodes.VALIDATION_ERROR,
        'Mã con trỏ (cursor) không hợp lệ',
      );
    }

    const parts = token.split('.');
    if (parts.length !== 2) {
      throw new DomainException(
        CoreErrorCodes.VALIDATION_ERROR,
        'Mã con trỏ (cursor) sai định dạng cấu trúc token',
      );
    }

    const [payloadB64, signature] = parts;

    // 1. Kiểm tra chữ ký HMAC (chống can thiệp / tamper-proof)
    const expectedSig = createHmac('sha256', secretKey)
      .update(payloadB64)
      .digest('base64url');

    const sigBuf = Buffer.from(signature, 'utf8');
    const expectedSigBuf = Buffer.from(expectedSig, 'utf8');

    if (
      sigBuf.length !== expectedSigBuf.length ||
      !timingSafeEqual(sigBuf, expectedSigBuf)
    ) {
      throw new DomainException(
        CoreErrorCodes.VALIDATION_ERROR,
        'Mã con trỏ (cursor) không hợp lệ hoặc đã bị thay đổi',
      );
    }

    // 2. Parse payload JSON
    let payload: CursorPayload<TId>;
    try {
      const jsonStr = Buffer.from(payloadB64, 'base64url').toString('utf8');
      const rawObj = JSON.parse(jsonStr);
      if (!rawObj || typeof rawObj !== 'object') {
        throw new Error('Invalid cursor payload structure');
      }
      if (
        !rawObj.id ||
        !rawObj.createdAt ||
        Number.isNaN(new Date(rawObj.createdAt).getTime())
      ) {
        throw new Error('Invalid cursor anchor properties');
      }
      payload = {
        createdAt: rawObj.createdAt,
        id: rawObj.id as TId,
        filterHash: rawObj.filterHash,
        issuedAt: Number(rawObj.issuedAt),
      };
    } catch {
      throw new DomainException(
        CoreErrorCodes.VALIDATION_ERROR,
        'Dữ liệu payload con trỏ (cursor) không đúng định dạng',
      );
    }

    // 3. Kiểm tra hạn sử dụng (TTL 24 giờ)
    if (Date.now() - payload.issuedAt > maxAgeMs) {
      throw new DomainException(
        CoreErrorCodes.VALIDATION_ERROR,
        'Mã con trỏ (cursor) đã hết hạn (quá 24 giờ), vui lòng đồng bộ lại từ đầu',
      );
    }

    // 4. Kiểm tra độ khớp của bộ lọc (Filter Binding)
    if (
      payload.filterHash &&
      options?.expectedFilterHash &&
      payload.filterHash !== options.expectedFilterHash
    ) {
      throw new DomainException(
        CoreErrorCodes.VALIDATION_ERROR,
        'Mã con trỏ (cursor) không khớp với bộ lọc dữ liệu của yêu cầu hiện tại',
      );
    }

    return payload;
  }

  /**
   * Phân tích con trỏ đầu vào thành ParsedCursor một cách sạch sẽ (Clean & DRY)
   * - Nếu là Opaque Token (chứa dấu '.'): Giải mã, thẩm định chữ ký HMAC, TTL và Filter Hash.
   * - Nếu là Legacy Raw ID: Giữ nguyên ID và đánh dấu isLegacy = true.
   * - Nếu rỗng / undefined: Trả về null.
   */
  static parse<TId = string>(
    cursor: string | undefined | null,
    options?: DecodeCursorOptions,
  ): ParsedCursor<TId> | null {
    if (!cursor || typeof cursor !== 'string' || cursor.trim().length === 0) {
      return null;
    }

    const trimmed = cursor.trim();
    if (trimmed.includes('.')) {
      const payload = this.decode<TId>(trimmed, options);
      return {
        id: payload.id,
        createdAt: new Date(payload.createdAt),
        isLegacy: false,
        filterHash: payload.filterHash,
      };
    }

    return {
      id: trimmed as unknown as TId,
      isLegacy: true,
    };
  }

  /**
   * Chuyển đổi mảng kết quả DB thành CursorPage chuẩn Opaque Token (Thay thế 100% boilerplate lặp lại)
   */
  static toPage<T, TId = string>(
    rows: readonly T[],
    limit: number,
    extractAnchor: (item: T) => CursorAnchor<TId>,
    options?: { filterHash?: string; secretKey?: string },
  ): CursorPage<T> {
    const hasMore = rows.length > limit;
    const data = rows.slice(0, limit);

    let nextCursor: string | null = null;
    if (hasMore && data.length > 0) {
      const anchor = extractAnchor(data[data.length - 1]);
      const createdAtIso =
        anchor.createdAt instanceof Date
          ? anchor.createdAt.toISOString()
          : new Date(anchor.createdAt).toISOString();

      nextCursor = this.encode<TId>(
        {
          id: anchor.id,
          createdAt: createdAtIso,
          filterHash: options?.filterHash,
        },
        options?.secretKey,
      );
    }

    return {
      data,
      meta: { hasMore, nextCursor },
    };
  }
}
