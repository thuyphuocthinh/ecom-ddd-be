import { describe, it, expect } from 'vitest';
import {
  CURSOR_DEFAULT_PAGE_SIZE,
  CURSOR_MAX_PAGE_SIZE,
  toCursorPage,
} from './cursor-page.js';

const row = (id: number) => ({ id: `row-${id}` });
const rows = (n: number) => Array.from({ length: n }, (_, i) => row(i + 1));
const idOf = (r: { id: string }) => r.id;

describe('toCursorPage', () => {
  it('cuts the extra row off and points the cursor at the last row that is kept', () => {
    const page = toCursorPage(rows(4), 3, idOf); // asked for limit + 1 = 4

    expect(page.data).toEqual(rows(3));
    expect(page.meta).toEqual({ hasMore: true, nextCursor: 'row-3' });
  });

  it('has no next page when the database found no more than the limit', () => {
    expect(toCursorPage(rows(3), 3, idOf)).toEqual({
      data: rows(3),
      meta: { hasMore: false, nextCursor: null },
    });
    expect(toCursorPage(rows(2), 3, idOf).meta).toEqual({
      hasMore: false,
      nextCursor: null,
    });
  });

  it('is an empty last page when there are no rows', () => {
    expect(toCursorPage([], 20, idOf)).toEqual({
      data: [],
      meta: { hasMore: false, nextCursor: null },
    });
  });

  it('works with a limit of 1', () => {
    const page = toCursorPage(rows(2), 1, idOf);

    expect(page.data).toEqual([row(1)]);
    expect(page.meta).toEqual({ hasMore: true, nextCursor: 'row-1' });
  });

  it('does not change the rows it was given', () => {
    const given = rows(4);

    toCursorPage(given, 3, idOf);

    expect(given).toHaveLength(4);
  });
});

describe('the cursor page size', () => {
  it('is 20 unless asked, and at most 50', () => {
    expect(CURSOR_DEFAULT_PAGE_SIZE).toBe(20);
    expect(CURSOR_MAX_PAGE_SIZE).toBe(50);
  });
});
