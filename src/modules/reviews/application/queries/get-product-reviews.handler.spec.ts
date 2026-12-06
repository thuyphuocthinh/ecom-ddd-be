import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  CatalogErrorCodes,
  CoreErrorCodes,
  CursorTokenUtil,
} from '@/core/index.js';
import { ProductReview, type IReviewRepository } from '../../domain/index.js';
import { GetProductReviewsQuery } from './get-product-reviews.query.js';
import { GetProductReviewsHandler } from './get-product-reviews.handler.js';

describe('GetProductReviewsHandler', () => {
  let reviewRepoMock: {
    getProductSummary: ReturnType<typeof vi.fn>;
    listByProductKeyset: ReturnType<typeof vi.fn>;
  };
  let handler: GetProductReviewsHandler;

  beforeEach(() => {
    reviewRepoMock = {
      getProductSummary: vi.fn(),
      listByProductKeyset: vi.fn(),
    };
    handler = new GetProductReviewsHandler(
      reviewRepoMock as unknown as IReviewRepository,
    );
  });

  it('returns summary, items, and filter-bound nextCursor when hasMore is true', async () => {
    const summary = {
      ratingAvg: 4.5,
      reviewCount: 2,
      breakdown: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 1 },
    };
    const item = ProductReview.reconstitute({
      id: 'rev_1',
      productId: 'prod_1',
      orderItemId: 'item_1',
      userId: 'user_1',
      authorName: 'Lan',
      variantLabel: null,
      rating: 5,
      comment: 'Rất tốt',
      createdAt: new Date('2026-12-06T01:00:00Z'),
    });

    reviewRepoMock.getProductSummary.mockResolvedValue(summary);
    reviewRepoMock.listByProductKeyset.mockResolvedValue({
      items: [item],
      hasMore: true,
    });

    const result = await handler.execute(
      new GetProductReviewsQuery('prod_1', 5, 'newest', undefined, 1),
    );

    expect(result.summary).toEqual(summary);
    expect(result.items).toEqual([item]);
    expect(result.meta.hasMore).toBe(true);
    expect(result.meta.nextCursor).toBeTruthy();

    const expectedFilterHash = CursorTokenUtil.computeFilterHash({
      productId: 'prod_1',
      rating: 5,
      sort: 'newest',
    });
    const decoded = CursorTokenUtil.decode(result.meta.nextCursor!, {
      expectedFilterHash,
    });
    expect(decoded.id).toBe('rev_1');
  });

  it('rejects tampered or filter-mismatched cursor', async () => {
    const wrongCursor = CursorTokenUtil.encode({
      id: 'rev_1',
      createdAt: '2026-12-06T01:00:00.000Z',
      filterHash: CursorTokenUtil.computeFilterHash({
        productId: 'prod_1',
        rating: 5,
        sort: 'newest',
      }),
    });

    await expect(
      handler.execute(
        new GetProductReviewsQuery('prod_1', 4, 'newest', wrongCursor, 10),
      ),
    ).rejects.toMatchObject({ code: CoreErrorCodes.VALIDATION_ERROR.code });
  });

  it('throws CAT-010 when product is not found or not published', async () => {
    reviewRepoMock.getProductSummary.mockResolvedValue(null);
    reviewRepoMock.listByProductKeyset.mockResolvedValue({
      items: [],
      hasMore: false,
    });

    await expect(
      handler.execute(new GetProductReviewsQuery('missing_prod')),
    ).rejects.toMatchObject({ code: CatalogErrorCodes.PRODUCT_NOT_FOUND.code });
  });
});
