import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { ICurrentUser } from '@/core/index.js';
import { ProductReview } from '../../domain/index.js';
import { CreateReviewCommand } from '../../application/commands/create-review.command.js';
import { GetOrderReviewStatusQuery } from '../../application/queries/get-order-review-status.query.js';
import { GetProductReviewsQuery } from '../../application/queries/get-product-reviews.query.js';
import { ProductReviewsController } from './product-reviews.controller.js';
import { ReviewsController } from './reviews.controller.js';

describe('Reviews controllers', () => {
  const user = { id: 'user_1' } as ICurrentUser;
  const sampleReview = ProductReview.reconstitute({
    id: 'rev_100',
    productId: 'prod_1',
    orderItemId: 'item_1',
    userId: 'user_1',
    authorName: 'An',
    variantLabel: 'Size: M',
    rating: 5,
    comment: null,
    createdAt: new Date('2026-12-06T02:00:00.000Z'),
  });

  let commandBusMock: { execute: ReturnType<typeof vi.fn> };
  let queryBusMock: { execute: ReturnType<typeof vi.fn> };
  let reviewsController: ReviewsController;
  let productReviewsController: ProductReviewsController;

  beforeEach(() => {
    commandBusMock = { execute: vi.fn() };
    queryBusMock = { execute: vi.fn() };
    reviewsController = new ReviewsController(
      commandBusMock as unknown as CommandBus,
      queryBusMock as unknown as QueryBus,
    );
    productReviewsController = new ProductReviewsController(
      queryBusMock as unknown as QueryBus,
    );
  });

  it('delegates create review to CommandBus and maps CreateReviewResponseDto', async () => {
    commandBusMock.execute.mockResolvedValue({
      review: sampleReview,
      ratingAvg: 5,
      reviewCount: 1,
    });

    const response = await reviewsController.create(user, {
      orderId: 'order_1',
      skuId: 'sku_1',
      rating: 5,
    });

    expect(commandBusMock.execute).toHaveBeenCalledWith(
      new CreateReviewCommand('user_1', 'order_1', 'sku_1', 5, undefined),
    );
    expect(response).toEqual({
      review: {
        id: 'rev_100',
        productId: 'prod_1',
        authorName: 'An',
        variantLabel: 'Size: M',
        rating: 5,
        comment: null,
        verifiedPurchase: true,
        createdAt: '2026-12-06T02:00:00.000Z',
      },
      ratingAvg: 5,
      reviewCount: 1,
    });
  });

  it('delegates getOrderReviewStatus to QueryBus and maps OrderReviewStatusResponseDto', async () => {
    queryBusMock.execute.mockResolvedValue({
      orderId: 'order_1',
      orderStatus: 'DELIVERED',
      items: [{ skuId: 'sku_1', reviewed: true, review: sampleReview }],
    });

    const response = await reviewsController.getOrderReviewStatus(
      user,
      'order_1',
    );

    expect(queryBusMock.execute).toHaveBeenCalledWith(
      new GetOrderReviewStatusQuery('user_1', 'order_1'),
    );
    expect(response.items).toHaveLength(1);
    expect(response.items[0].reviewed).toBe(true);
    expect(response.items[0].review?.createdAt).toBe(
      '2026-12-06T02:00:00.000Z',
    );
  });

  it('delegates listByProduct to QueryBus and maps ProductReviewsResponseDto', async () => {
    queryBusMock.execute.mockResolvedValue({
      summary: {
        ratingAvg: 5,
        reviewCount: 1,
        breakdown: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 1 },
      },
      items: [sampleReview],
      meta: { hasMore: false, nextCursor: null },
    });

    const response = await productReviewsController.listByProduct('prod_1', {
      rating: 5,
      sort: 'newest',
      limit: 10,
    });

    expect(queryBusMock.execute).toHaveBeenCalledWith(
      new GetProductReviewsQuery('prod_1', 5, 'newest', undefined, 10),
    );
    expect(response.summary.ratingAvg).toBe(5);
    expect(response.items).toHaveLength(1);
    expect(response.meta).toEqual({ hasMore: false, nextCursor: null });
  });
});
