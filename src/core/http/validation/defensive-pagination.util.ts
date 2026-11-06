import { BadRequestException } from '@nestjs/common';
import {
  NUMBERED_MAX_PAGE,
  NUMBERED_MAX_SKIP,
  NUMBERED_COUNT_CEILING,
  NUMBERED_DEFAULT_PAGE_SIZE,
  NUMBERED_MAX_PAGE_SIZE,
  parseNumberedPagination,
  toNumberedPageWithTotalPages,
  type NumberedPage,
} from '../../domain/types/numbered-page.js';

export interface DefensivePaginationOptions {
  defaultLimit?: number;
  maxLimit?: number;
  maxPage?: number;
  maxSkip?: number;
}

export interface CappedPosition {
  page: number;
  limit: number;
  total: number;
}

/**
 * 1. Chuẩn hóa tham số phân trang VÀ chặn trần Deep Offset chống DoS Database.
 * Triệt tiêu hoàn toàn mã lặp `if (page > MAX || skip > MAX)` ở các Service.
 *
 * @throws BadRequestException (MAX_PAGINATION_WINDOW_EXCEEDED) nếu vượt ngưỡng.
 */
export function parseDefensivePagination(
  query: { page?: number; limit?: number },
  options?: DefensivePaginationOptions,
): { page: number; limit: number; skip: number } {
  const maxPage = options?.maxPage ?? NUMBERED_MAX_PAGE;
  const maxSkip = options?.maxSkip ?? NUMBERED_MAX_SKIP;

  const pagination = parseNumberedPagination(
    query,
    options?.defaultLimit ?? NUMBERED_DEFAULT_PAGE_SIZE,
    options?.maxLimit ?? NUMBERED_MAX_PAGE_SIZE,
  );

  if (pagination.page > maxPage || pagination.skip > maxSkip) {
    throw new BadRequestException({
      code: 'MAX_PAGINATION_WINDOW_EXCEEDED',
      message: `Phân trang vượt quá giới hạn tối đa (page <= ${maxPage}, skip <= ${maxSkip}). Vui lòng thu hẹp bộ lọc ngày hoặc trạng thái để tra cứu.`,
    });
  }

  return pagination;
}

/**
 * 2. Đóng gói kết quả phân trang kèm cơ chế Capped Count bảo vệ Database.
 * Tự động áp trần đếm tại ngưỡng `ceiling` (mặc định 1.000) và đánh dấu `totalCapped: true`.
 */
export function toCappedNumberedPage<T>(
  data: readonly T[],
  position: CappedPosition,
  ceiling = NUMBERED_COUNT_CEILING,
): NumberedPage<T> {
  const totalCapped = position.total > ceiling;
  const safeTotal = totalCapped ? ceiling : position.total;

  return toNumberedPageWithTotalPages(data, {
    page: position.page,
    limit: position.limit,
    total: safeTotal,
    totalCapped,
  });
}
