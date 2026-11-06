/**
 * Chuẩn RFC 9457 Problem Details for HTTP APIs
 * @see https://datatracker.ietf.org/doc/html/rfc9457
 */

/** Chi tiết từng tham số không hợp lệ trong trường hợp lỗi 400 Bad Request (Validation) */
export interface InvalidParam {
  /** Tên trường hoặc đường dẫn thuộc tính bị lỗi, ví dụ: "items[0].quantity", "price" */
  name: string;
  /** Lý do vi phạm quy tắc schema hoặc nghiệp vụ */
  reason: string;
  /** Mã lỗi validator máy đọc được, ví dụ: "MIN_VALUE", "IS_INT", "IS_NOT_EMPTY" */
  code?: string;
}

/**
 * Payload phản hồi lỗi chuẩn RFC 9457 mở rộng cho ecom-api
 * Header Content-Type bắt buộc: application/problem+json
 */
export interface ProblemDetailsResponse {
  /** URI định danh loại lỗi (ví dụ: "https://api.ecom.com/errors/ORD-001" hoặc URN "urn:ecom:error:ORD-001") */
  type: string;

  /** Tiêu đề ngắn gọn mô tả loại lỗi ở tầng HTTP, ví dụ: "Conflict", "Bad Request", "Unprocessable Content" */
  title: string;

  /** Mã trạng thái HTTP (3 chữ số) */
  status: number;

  /** Mô tả cụ thể, chi tiết cho lần xảy ra lỗi này */
  detail: string;

  /** Đường dẫn URL/endpoint phát sinh lỗi (Request Path), ví dụ: "/api/v1/orders/checkout" */
  instance: string;

  /** Mã lỗi nghiệp vụ đặc thù của domain (ví dụ: "ORD-001", "VALIDATION_ERROR", "AUTH-002") */
  code: string;

  /** Danh sách các trường dữ liệu vi phạm (chỉ xuất hiện trong lỗi 400 Validation) */
  invalid_params?: InvalidParam[];

  /** Mã vết phân tán (W3C traceparent / TraceId) phục vụ quan sát và điều tra log */
  trace_id: string;

  /** Thời điểm xảy ra lỗi theo chuẩn ISO 8601 UTC */
  timestamp: string;

  // -----------------------------------------------------------------------------------
  // BACKWARD COMPATIBILITY (Duy trì song song để không làm gãy Frontend / Test suite cũ)
  // -----------------------------------------------------------------------------------
  /** @deprecated Dùng `status` theo chuẩn RFC 9457. Giữ lại cho client cũ đọc `res.data.statusCode`. */
  statusCode?: number;

  /** @deprecated Dùng `detail` theo chuẩn RFC 9457. Giữ lại cho client cũ đọc `res.data.message`. */
  message?: string;

  /** @deprecated Dùng `invalid_params`. Giữ lại mảng raw string cho các test cũ nếu cần. */
  errors?: unknown;

  /** @deprecated Dùng `trace_id` theo chuẩn RFC 9457 / snake_case. Giữ lại camelCase cho client cũ. */
  traceId?: string;
}

/** Prefix URI chuẩn cho loại lỗi */
export const ERROR_TYPE_PREFIX = 'https://api.ecom.com/errors';

/** Helper sinh type URI từ mã lỗi domain */
export function buildErrorTypeUri(code: string): string {
  return `${ERROR_TYPE_PREFIX}/${encodeURIComponent(code)}`;
}
