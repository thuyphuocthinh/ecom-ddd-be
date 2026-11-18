/**
 * Trạng thái của một bản ghi Idempotency trong Redis (Không dùng string hardcode)
 */
export enum IdempotencyStatus {
  PROCESSING = 'processing',
  COMPLETED = 'completed',
}

export interface IdempotencyRecord<T> {
  status: IdempotencyStatus;
  /** Hash SHA-256 của request payload để phát hiện thay đổi tham số */
  fingerprint: string;
  /** Response lưu lại để replay cho client */
  response?: T;
}

export const IDEMPOTENCY_CONSTANTS = {
  PREFIX: 'idempotency',
  /** Thời gian giữ khóa processing (chống deadlock khi server crash): 5 phút */
  PROCESSING_TTL_SECONDS: 5 * 60,
  /** Thời gian lưu kết quả hoàn tất để replay: 24 giờ */
  COMPLETED_TTL_SECONDS: 24 * 60 * 60,
} as const;
