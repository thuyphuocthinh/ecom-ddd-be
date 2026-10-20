import { describe, expect, it } from 'vitest';
import { MAX_RESULT_WINDOW, hasReadableNextPage } from './product-search.js';

describe('hasReadableNextPage', () => {
  it('is false on the last page of a short list', () => {
    expect(hasReadableNextPage(3, 10, 30)).toBe(false);
    expect(hasReadableNextPage(2, 10, 15)).toBe(false);
  });

  it('is true while rows are left and the next page ends inside the window', () => {
    expect(hasReadableNextPage(1, 10, 25)).toBe(true);
    expect(hasReadableNextPage(2, 10, 25)).toBe(true);
  });

  it('is false when the next page would pass the window, even if rows are left (limit 12: page 83 reaches 996, page 84 would reach 1008)', () => {
    expect(hasReadableNextPage(83, 12, MAX_RESULT_WINDOW)).toBe(false);
    expect(hasReadableNextPage(82, 12, MAX_RESULT_WINDOW)).toBe(true);
  });

  it('is true up to the page that ends exactly on the window, false after it', () => {
    expect(hasReadableNextPage(99, 10, MAX_RESULT_WINDOW)).toBe(true);
    expect(hasReadableNextPage(100, 10, MAX_RESULT_WINDOW)).toBe(false);
  });
});
