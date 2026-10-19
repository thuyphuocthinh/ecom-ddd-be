import { describe, it, expect } from 'vitest';
import {
  NUMBERED_DEFAULT_PAGE_SIZE,
  NUMBERED_MAX_PAGE_SIZE,
  parseNumberedPagination,
  toNumberedPage,
  toNumberedPageWithTotalPages,
} from './numbered-page.js';

const row = (id: number) => ({ id: `row-${id}` });
const rows = (n: number) => Array.from({ length: n }, (_, i) => row(i + 1));

describe('toNumberedPage', () => {
  const position = (over = {}) => ({
    page: 1,
    limit: 20,
    total: 45,
    totalCapped: false,
    ...over,
  });

  it('says there is more while the pages read so far do not reach the total', () => {
    expect(toNumberedPage(rows(20), position({ page: 1 })).meta.hasMore).toBe(
      true,
    );
    expect(toNumberedPage(rows(20), position({ page: 2 })).meta.hasMore).toBe(
      true,
    );
    expect(toNumberedPage(rows(5), position({ page: 3 })).meta.hasMore).toBe(
      false,
    );
  });

  it('has no more when the page reaches exactly the total', () => {
    expect(
      toNumberedPage(rows(20), position({ page: 2, total: 40 })).meta.hasMore,
    ).toBe(false);
  });

  it('keeps the position and the capped total as they are given', () => {
    expect(
      toNumberedPage(rows(50), {
        page: 20,
        limit: 50,
        total: 1000,
        totalCapped: true,
      }).meta,
    ).toEqual({
      page: 20,
      limit: 50,
      hasMore: false,
      total: 1000,
      totalCapped: true,
    });
  });

  it('a page past the end is empty with no more', () => {
    const page = toNumberedPage([], position({ page: 9 }));

    expect(page.data).toEqual([]);
    expect(page.meta.hasMore).toBe(false);
  });

  it('a capped total keeps saying there is more until the window is read', () => {
    expect(
      toNumberedPage(rows(20), {
        page: 1,
        limit: 20,
        total: 1000,
        totalCapped: true,
      }).meta.hasMore,
    ).toBe(true);
  });
});

describe('toNumberedPageWithTotalPages', () => {
  it('adds how many pages there are, rounding up', () => {
    const page = toNumberedPageWithTotalPages(rows(10), {
      page: 1,
      limit: 10,
      total: 25,
    });

    expect(page.meta).toEqual({
      page: 1,
      limit: 10,
      hasMore: true,
      total: 25,
      totalCapped: false,
      totalPages: 3,
    });
  });

  it('is one page, not zero, when nothing matches', () => {
    const page = toNumberedPageWithTotalPages([], {
      page: 1,
      limit: 10,
      total: 0,
    });

    expect(page.meta.totalPages).toBe(1);
    expect(page.meta.hasMore).toBe(false);
  });

  it('does not divide by a limit of 0', () => {
    expect(
      toNumberedPageWithTotalPages([], { page: 1, limit: 0, total: 5 }).meta
        .totalPages,
    ).toBe(5);
  });
});

describe('parseNumberedPagination', () => {
  it('defaults to page 1 and 10 rows, and works out how many rows to skip', () => {
    expect(parseNumberedPagination({})).toEqual({
      page: 1,
      limit: 10,
      skip: 0,
    });
    expect(parseNumberedPagination({ page: 3, limit: 20 })).toEqual({
      page: 3,
      limit: 20,
      skip: 40,
    });
  });

  it('keeps page at 1 or more and limit between 1 and 100', () => {
    expect(parseNumberedPagination({ page: -4, limit: 500 })).toEqual({
      page: 1,
      limit: 100,
      skip: 0,
    });
  });
});

describe('the numbered page size', () => {
  it('is 10 unless asked, and at most 100', () => {
    expect(NUMBERED_DEFAULT_PAGE_SIZE).toBe(10);
    expect(NUMBERED_MAX_PAGE_SIZE).toBe(100);
  });
});
