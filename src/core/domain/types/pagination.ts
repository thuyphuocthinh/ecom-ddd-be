export interface PaginatedMeta {
  hasMore: boolean;
  nextCursor: string | null;
}

export interface PaginatedResult<T> {
  data: T[];
  meta: PaginatedMeta;
}

/** The page size when a request does not say, and the most a request may ask for. */
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;

/**
 * A page read by position in a list ("page 3"): `total` is how many rows match, counted only up
 * to a ceiling, and `totalCapped` says that more than that match.
 */
export interface PageMeta {
  page: number;
  limit: number;
  hasMore: boolean;
  total: number;
  totalCapped: boolean;
  totalPages?: number;
}

export interface PagedResult<T> {
  data: T[];
  meta: PageMeta;
}

/**
 * Turns the rows of a keyset query into a page. Ask the database for `limit + 1` rows: the extra
 * one is only there to tell whether there is a next page, it is cut off here, and the key of the
 * last row that is kept becomes the cursor of the next page.
 */
export function toCursorPage<T>(
  rows: readonly T[],
  limit: number,
  cursorOf: (row: T) => string,
): PaginatedResult<T> {
  const hasMore = rows.length > limit;
  const data = rows.slice(0, limit);
  return {
    data,
    meta: {
      hasMore,
      nextCursor: hasMore ? cursorOf(data[data.length - 1]) : null,
    },
  };
}

export function toPage<T>(
  rows: readonly T[],
  position: {
    page: number;
    limit: number;
    total: number;
    totalCapped: boolean;
    totalPages?: number;
  },
): PagedResult<T> {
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
 * Normalizes page and limit parameters for offset-based pagination and calculates database skip.
 * Clamps page to >= 1 and limit to [1, maxLimit].
 */
export function parseNumberedPagination(
  query: { page?: number; limit?: number },
  defaultLimit = 10,
  maxLimit = 100,
): { page: number; limit: number; skip: number } {
  const page = Math.max(1, query.page || 1);
  const limit = Math.min(maxLimit, Math.max(1, query.limit || defaultLimit));
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

/**
 * Turns rows into a numbered page for Admin Portal, calculating totalPages.
 */
export function toAdminPage<T>(
  rows: readonly T[],
  position: {
    page: number;
    limit: number;
    total: number;
    totalCapped?: boolean;
  },
): PagedResult<T> {
  const { page, limit, total, totalCapped = false } = position;
  const safeLimit = Math.max(1, limit);
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  return toPage(rows, {
    page,
    limit,
    total,
    totalCapped,
    totalPages,
  });
}
