/**
 * Cấu trúc Payload bên trong một Opaque Cursor Token.
 * Hỗ trợ generic TId để linh hoạt cho cả OrderId, UserId hoặc chuỗi ID thông thường.
 */
export interface CursorPayload<TId = string> {
  /** Mốc thời gian ISO 8601 của bản ghi neo cuối trang trước */
  createdAt: string;

  /** Khóa phụ duy nhất (Tie-breaker ID) của bản ghi neo */
  id: TId;

  /** Hash ngắn đại diện cho bộ lọc tìm kiếm để chống tráo filter giữa các trang */
  filterHash?: string;

  /** Thời điểm phát hành token (Unix timestamp tính bằng mili-giây) */
  issuedAt: number;
}

/**
 * Cặp khóa neo phục vụ việc sinh con trỏ trang kế tiếp (Next Cursor Anchor)
 */
export interface CursorAnchor<TId = string> {
  id: TId;
  createdAt: Date | string;
}

/**
 * Kết quả phân tích con trỏ đầu vào:
 * Phân biệt rõ Opaque Token chuẩn (đã giải mã) và Legacy Raw ID (để tương thích ngược)
 */
export interface ParsedCursor<TId = string> {
  id: TId;
  createdAt?: Date;
  isLegacy: boolean;
  filterHash?: string;
}

/** Hạn sử dụng tối đa của một Cursor: 24 giờ */
export const CURSOR_MAX_AGE_MS = 24 * 60 * 60 * 1000;
