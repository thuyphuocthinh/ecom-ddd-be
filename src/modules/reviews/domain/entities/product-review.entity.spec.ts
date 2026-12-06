import { describe, it, expect } from 'vitest';
import { DomainException, ReviewErrorCodes } from '@/core/index.js';
import {
  DEFAULT_REVIEW_AUTHOR_NAME,
  MAX_REVIEW_COMMENT_LENGTH,
  ProductReview,
  REVIEW_ID_PREFIX,
  formatVariantLabel,
  normalizeReviewComment,
} from './product-review.entity.js';

describe('ProductReview entity', () => {
  it('creates a valid review without comment (optional comment)', () => {
    const review = ProductReview.create({
      productId: 'prod_1',
      orderItemId: 'item_1',
      userId: 'user_1',
      authorName: '  Nguyễn Văn A  ',
      attributes: { Màu: 'Titan', 'Dung lượng': '256GB' },
      rating: 5,
    });

    expect(review.id.startsWith(REVIEW_ID_PREFIX)).toBe(true);
    expect(review.authorName).toBe('Nguyễn Văn A');
    expect(review.variantLabel).toBe('Màu: Titan · Dung lượng: 256GB');
    expect(review.rating).toBe(5);
    expect(review.comment).toBeNull();
  });

  it('normalizes whitespace-only comment to null and trims valid comment', () => {
    expect(normalizeReviewComment('   \n\t  ')).toBeNull();
    expect(normalizeReviewComment('  Hàng đẹp, giao nhanh  ')).toBe(
      'Hàng đẹp, giao nhanh',
    );
  });

  it('falls back to default authorName when displayName is empty', () => {
    const review = ProductReview.create({
      productId: 'prod_1',
      orderItemId: 'item_1',
      userId: 'user_1',
      authorName: '   ',
      rating: 4,
      comment: 'Ổn trong tầm giá',
    });

    expect(review.authorName).toBe(DEFAULT_REVIEW_AUTHOR_NAME);
    expect(review.comment).toBe('Ổn trong tầm giá');
  });

  it('rejects non-integer or out-of-range rating with REV-005', () => {
    for (const invalidRating of [0, 6, -1, 4.5, NaN]) {
      expect(() =>
        ProductReview.create({
          productId: 'prod_1',
          orderItemId: 'item_1',
          userId: 'user_1',
          rating: invalidRating,
        }),
      ).toThrowError(DomainException);

      try {
        ProductReview.create({
          productId: 'prod_1',
          orderItemId: 'item_1',
          userId: 'user_1',
          rating: invalidRating,
        });
      } catch (err) {
        expect((err as DomainException).code).toBe(
          ReviewErrorCodes.INVALID_RATING.code,
        );
      }
    }
  });

  it('rejects comment longer than 1000 characters with REV-000', () => {
    const longComment = 'a'.repeat(MAX_REVIEW_COMMENT_LENGTH + 1);
    try {
      ProductReview.create({
        productId: 'prod_1',
        orderItemId: 'item_1',
        userId: 'user_1',
        rating: 5,
        comment: longComment,
      });
      expect.unreachable('Expected DomainException to be thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(DomainException);
      expect((err as DomainException).code).toBe(
        ReviewErrorCodes.DOMAIN_EXCEPTION.code,
      );
    }
  });

  it('formats empty or null attributes to null variantLabel', () => {
    expect(formatVariantLabel(null)).toBeNull();
    expect(formatVariantLabel({})).toBeNull();
    expect(formatVariantLabel({ color: '' })).toBeNull();
  });
});
