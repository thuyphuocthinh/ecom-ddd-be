import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import {
  parseDefensivePagination,
  toCappedNumberedPage,
} from './defensive-pagination.util.js';
import {
  NUMBERED_MAX_PAGE,
  NUMBERED_COUNT_CEILING,
} from '../../domain/types/numbered-page.js';

describe('DefensivePaginationUtil', () => {
  describe('parseDefensivePagination', () => {
    it('normalizes valid query into page, limit, and skip', () => {
      const result = parseDefensivePagination({ page: 2, limit: 20 });
      expect(result).toEqual({ page: 2, limit: 20, skip: 20 });
    });

    it('clamps negative or zero page and uses safe defaults when undefined', () => {
      const result = parseDefensivePagination({});
      expect(result.page).toBe(1);
      expect(result.limit).toBe(10);
      expect(result.skip).toBe(0);

      const clamped = parseDefensivePagination({ page: 0, limit: -5 });
      expect(clamped.page).toBe(1);
      expect(clamped.limit).toBe(1);
      expect(clamped.skip).toBe(0);
    });

    it('throws BadRequestException when page exceeds NUMBERED_MAX_PAGE', () => {
      expect(() =>
        parseDefensivePagination({ page: NUMBERED_MAX_PAGE + 1, limit: 10 }),
      ).toThrow(BadRequestException);

      try {
        parseDefensivePagination({ page: NUMBERED_MAX_PAGE + 1, limit: 10 });
      } catch (err: any) {
        expect(err.getResponse()).toEqual(
          expect.objectContaining({
            code: 'MAX_PAGINATION_WINDOW_EXCEEDED',
          }),
        );
      }
    });

    it('throws BadRequestException when skip exceeds NUMBERED_MAX_SKIP', () => {
      // page 21 with limit 50 -> skip = 20 * 50 = 1000 (ok)
      // page 22 with limit 50 -> skip = 21 * 50 = 1050 (> 1000, exceeded!)
      expect(() => parseDefensivePagination({ page: 22, limit: 50 })).toThrow(
        BadRequestException,
      );
    });
  });

  describe('toCappedNumberedPage', () => {
    const fakeData = [{ id: '1' }, { id: '2' }];

    it('does not cap when total is below ceiling', () => {
      const result = toCappedNumberedPage(fakeData, {
        page: 1,
        limit: 10,
        total: 50,
      });

      expect(result.meta.total).toBe(50);
      expect(result.meta.totalCapped).toBe(false);
      expect(result.meta.totalPages).toBe(5);
      expect(result.meta.hasMore).toBe(true);
    });

    it('caps total at NUMBERED_COUNT_CEILING when total exceeds ceiling', () => {
      const result = toCappedNumberedPage(fakeData, {
        page: 1,
        limit: 10,
        total: 5000,
      });

      expect(result.meta.total).toBe(NUMBERED_COUNT_CEILING);
      expect(result.meta.totalCapped).toBe(true);
      expect(result.meta.totalPages).toBe(
        Math.ceil(NUMBERED_COUNT_CEILING / 10),
      );
    });
  });
});
