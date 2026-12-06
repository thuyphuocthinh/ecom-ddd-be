import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  CACHE,
  DomainException,
  RedisService,
  ReviewErrorCodes,
} from '@/core/index.js';
import { ProductReview, type IReviewRepository } from '../../domain/index.js';
import { CreateReviewCommand } from './create-review.command.js';
import { CreateReviewHandler } from './create-review.handler.js';

describe('CreateReviewHandler', () => {
  let reviewRepoMock: {
    findCreateContext: ReturnType<typeof vi.fn>;
    createAndRecalculate: ReturnType<typeof vi.fn>;
  };
  let redisMock: {
    invalidateDetail: ReturnType<typeof vi.fn>;
    bumpVersion: ReturnType<typeof vi.fn>;
  };
  let handler: CreateReviewHandler;

  beforeEach(() => {
    reviewRepoMock = {
      findCreateContext: vi.fn(),
      createAndRecalculate: vi.fn(),
    };
    redisMock = {
      invalidateDetail: vi.fn().mockResolvedValue(undefined),
      bumpVersion: vi.fn().mockResolvedValue(2),
    };
    handler = new CreateReviewHandler(
      reviewRepoMock as unknown as IReviewRepository,
      redisMock as unknown as RedisService,
    );
  });

  it('creates a review for a DELIVERED order item and invalidates catalog cache', async () => {
    reviewRepoMock.findCreateContext.mockResolvedValue({
      orderItemId: 'item_1',
      orderStatus: 'DELIVERED',
      orderUserId: 'user_1',
      skuId: 'sku_1',
      productId: 'prod_1',
      attributes: { Màu: 'Đen' },
      authorName: 'Minh',
    });

    const persisted = ProductReview.reconstitute({
      id: 'rev_123',
      productId: 'prod_1',
      orderItemId: 'item_1',
      userId: 'user_1',
      authorName: 'Minh',
      variantLabel: 'Màu: Đen',
      rating: 5,
      comment: null,
      createdAt: new Date('2026-12-06T01:00:00Z'),
    });

    reviewRepoMock.createAndRecalculate.mockResolvedValue({
      review: persisted,
      ratingAvg: 4.8,
      reviewCount: 5,
      productSlug: 'ao-thun-den',
    });

    const result = await handler.execute(
      new CreateReviewCommand('user_1', 'order_1', 'sku_1', 5),
    );

    expect(result).toEqual({
      review: persisted,
      ratingAvg: 4.8,
      reviewCount: 5,
    });
    expect(redisMock.invalidateDetail).toHaveBeenCalledWith(
      CACHE.CATALOG.KEYS.PRODUCT_DETAIL('prod_1'),
    );
    expect(redisMock.invalidateDetail).toHaveBeenCalledWith(
      CACHE.CATALOG.KEYS.PRODUCT_DETAIL('ao-thun-den'),
    );
    expect(redisMock.bumpVersion).toHaveBeenCalledWith(
      CACHE.CATALOG.TRACKERS.SEARCH,
    );
  });

  it('does not fail review creation if Redis cache invalidation throws', async () => {
    reviewRepoMock.findCreateContext.mockResolvedValue({
      orderItemId: 'item_1',
      orderStatus: 'DELIVERED',
      orderUserId: 'user_1',
      skuId: 'sku_1',
      productId: 'prod_1',
      attributes: null,
      authorName: null,
    });
    const persisted = ProductReview.reconstitute({
      id: 'rev_124',
      productId: 'prod_1',
      orderItemId: 'item_1',
      userId: 'user_1',
      authorName: 'Khách hàng',
      variantLabel: null,
      rating: 4,
      comment: null,
      createdAt: new Date(),
    });
    reviewRepoMock.createAndRecalculate.mockResolvedValue({
      review: persisted,
      ratingAvg: 4,
      reviewCount: 1,
      productSlug: null,
    });
    redisMock.invalidateDetail.mockRejectedValue(new Error('Redis down'));

    const result = await handler.execute(
      new CreateReviewCommand('user_1', 'order_1', 'sku_1', 4),
    );

    expect(result.ratingAvg).toBe(4);
    expect(result.reviewCount).toBe(1);
  });

  it('throws REV-001 when order item is missing or belongs to another user', async () => {
    reviewRepoMock.findCreateContext.mockResolvedValue(null);
    await expect(
      handler.execute(new CreateReviewCommand('user_1', 'order_1', 'sku_1', 5)),
    ).rejects.toMatchObject({
      code: ReviewErrorCodes.ORDER_ITEM_NOT_FOUND.code,
    });

    reviewRepoMock.findCreateContext.mockResolvedValue({
      orderItemId: 'item_1',
      orderStatus: 'DELIVERED',
      orderUserId: 'other_user',
      skuId: 'sku_1',
      productId: 'prod_1',
      attributes: null,
      authorName: null,
    });
    await expect(
      handler.execute(new CreateReviewCommand('user_1', 'order_1', 'sku_1', 5)),
    ).rejects.toMatchObject({
      code: ReviewErrorCodes.ORDER_ITEM_NOT_FOUND.code,
    });
  });

  it('throws REV-002 when order is not DELIVERED', async () => {
    reviewRepoMock.findCreateContext.mockResolvedValue({
      orderItemId: 'item_1',
      orderStatus: 'SHIPPING',
      orderUserId: 'user_1',
      skuId: 'sku_1',
      productId: 'prod_1',
      attributes: null,
      authorName: null,
    });

    await expect(
      handler.execute(new CreateReviewCommand('user_1', 'order_1', 'sku_1', 5)),
    ).rejects.toMatchObject({
      code: ReviewErrorCodes.ORDER_NOT_DELIVERED.code,
    });
  });

  it('throws REV-004 when product/SKU is no longer available', async () => {
    reviewRepoMock.findCreateContext.mockResolvedValue({
      orderItemId: 'item_1',
      orderStatus: 'DELIVERED',
      orderUserId: 'user_1',
      skuId: 'sku_1',
      productId: null,
      attributes: null,
      authorName: null,
    });

    await expect(
      handler.execute(new CreateReviewCommand('user_1', 'order_1', 'sku_1', 5)),
    ).rejects.toMatchObject({
      code: ReviewErrorCodes.PRODUCT_UNAVAILABLE.code,
    });
  });

  it('propagates REV-003 when repository reports duplicate review', async () => {
    reviewRepoMock.findCreateContext.mockResolvedValue({
      orderItemId: 'item_1',
      orderStatus: 'DELIVERED',
      orderUserId: 'user_1',
      skuId: 'sku_1',
      productId: 'prod_1',
      attributes: null,
      authorName: null,
    });
    reviewRepoMock.createAndRecalculate.mockRejectedValue(
      new DomainException(ReviewErrorCodes.ALREADY_REVIEWED),
    );

    await expect(
      handler.execute(new CreateReviewCommand('user_1', 'order_1', 'sku_1', 5)),
    ).rejects.toMatchObject({ code: ReviewErrorCodes.ALREADY_REVIEWED.code });
  });
});
