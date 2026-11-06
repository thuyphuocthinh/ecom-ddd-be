/**
 * A page read by position in the list ("page 3 of 12"): the client sends `page` and `limit`. The
 * database skips `(page - 1) * limit` rows (OFFSET), so it gets slower the deeper the page, but
 * the client can jump to any page. Used by the admin lists and by product search. The other way
 * to page is `cursor-page.ts`.
 *
 * `total` is how many rows match, counted only up to a ceiling, and `totalCapped` says that more
 * than that match.
 */
export interface NumberedPageMeta {
  page: number;
  limit: number;
  hasMore: boolean;
  total: number;
  totalCapped: boolean;
  totalPages?: number;
}

export interface NumberedPage<T> {
  data: T[];
  meta: NumberedPageMeta;
}

/** The page size when a numbered request does not say, and the most it may ask for. */
export const NUMBERED_DEFAULT_PAGE_SIZE = 10;
export const NUMBERED_MAX_PAGE_SIZE = 100;

/** Giới hạn số trang tối đa cho phép duyệt số (chống tấn công cạn kiệt CPU do Deep Offset) */
export const NUMBERED_MAX_PAGE = 100;

/** Giới hạn số bản ghi bỏ qua (OFFSET) tối đa cho phép */
export const NUMBERED_MAX_SKIP = 1000;

/** Mốc đếm trần mặc định cho cơ chế Capped Count (totalCapped: true), tránh COUNT(*) cạn bảng lớn */
export const NUMBERED_COUNT_CEILING = 1000;

export function toNumberedPage<T>(
  rows: readonly T[],
  position: {
    page: number;
    limit: number;
    total: number;
    totalCapped: boolean;
    totalPages?: number;
  },
): NumberedPage<T> {
  const { page, limit, total, totalCapped, totalPages } = position;
  return {
    data: [...rows],
    meta: {
      page,
      limit,
      hasMore: page * limit < total,
      total,
      totalCapped,
      ...(totalPages !== undefined ? { totalPages } : {}),
    },
  };
}

/**
 * A numbered page whose `total` is the exact count, so it can also say how many pages there are
 * (`totalPages`, at least 1). For lists that count every matching row.
 */
export function toNumberedPageWithTotalPages<T>(
  rows: readonly T[],
  position: {
    page: number;
    limit: number;
    total: number;
    totalCapped?: boolean;
  },
): NumberedPage<T> {
  const { page, limit, total, totalCapped = false } = position;
  const safeLimit = Math.max(1, limit);
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  return toNumberedPage(rows, {
    page,
    limit,
    total,
    totalCapped,
    totalPages,
  });
}

/**
 * Normalizes `page` and `limit` of a numbered request and works out how many rows the database
 * skips. Clamps page to >= 1 and limit to [1, maxLimit].
 */
export function parseNumberedPagination(
  query: { page?: number; limit?: number },
  defaultLimit = NUMBERED_DEFAULT_PAGE_SIZE,
  maxLimit = NUMBERED_MAX_PAGE_SIZE,
): { page: number; limit: number; skip: number } {
  const page = Math.max(1, query.page || 1);
  const limit = Math.min(maxLimit, Math.max(1, query.limit || defaultLimit));
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}
