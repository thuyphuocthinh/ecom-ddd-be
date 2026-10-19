/**
 * A page read "after this row" (cursor / keyset): the client gets `meta.nextCursor` and sends it
 * back to read the next page. There is no page number and no total, so it stays fast however deep
 * the list goes. Used by the customer-facing lists. The other way to page is `numbered-page.ts`.
 */
export interface CursorPageMeta {
  hasMore: boolean;
  nextCursor: string | null;
}

export interface CursorPage<T> {
  data: T[];
  meta: CursorPageMeta;
}

/** The page size when a cursor request does not say, and the most it may ask for. */
export const CURSOR_DEFAULT_PAGE_SIZE = 20;
export const CURSOR_MAX_PAGE_SIZE = 50;

/**
 * Turns the rows of a keyset query into a page. Ask the database for `limit + 1` rows: the extra
 * one is only there to tell whether there is a next page, it is cut off here, and the key of the
 * last row that is kept becomes the cursor of the next page.
 */
export function toCursorPage<T>(
  rows: readonly T[],
  limit: number,
  cursorOf: (row: T) => string,
): CursorPage<T> {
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
