import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import {
  CACHE,
  DomainException,
  RedisService,
  ReviewErrorCodes,
} from '@/core/index.js';
import {
  ProductReview,
  REVIEW_REPOSITORY,
  type IReviewRepository,
} from '../../domain/index.js';
import { CreateReviewCommand } from './create-review.command.js';

export interface CreateReviewResult {
  review: ProductReview;
  ratingAvg: number;
  reviewCount: number;
}

@CommandHandler(CreateReviewCommand)
export class CreateReviewHandler implements ICommandHandler<
  CreateReviewCommand,
  CreateReviewResult
> {
  private readonly logger = new Logger(CreateReviewHandler.name);

  constructor(
    @Inject(REVIEW_REPOSITORY)
    private readonly reviewRepo: IReviewRepository,
    private readonly redis: RedisService,
  ) {}

  async execute(command: CreateReviewCommand): Promise<CreateReviewResult> {
    const ctx = await this.reviewRepo.findCreateContext(
      command.orderId,
      command.skuId,
    );

    if (!ctx || ctx.orderUserId !== command.userId) {
      throw new DomainException(ReviewErrorCodes.ORDER_ITEM_NOT_FOUND);
    }

    if (ctx.orderStatus !== 'DELIVERED') {
      throw new DomainException(ReviewErrorCodes.ORDER_NOT_DELIVERED);
    }

    if (!ctx.productId) {
      throw new DomainException(ReviewErrorCodes.PRODUCT_UNAVAILABLE);
    }

    const draft = ProductReview.create({
      productId: ctx.productId,
      orderItemId: ctx.orderItemId,
      userId: command.userId,
      authorName: ctx.authorName,
      attributes: ctx.attributes,
      rating: command.rating,
      comment: command.comment,
    });

    const saved = await this.reviewRepo.createAndRecalculate(draft);

    await this.invalidateCatalogCache(ctx.productId, saved.productSlug);

    return {
      review: saved.review,
      ratingAvg: saved.ratingAvg,
      reviewCount: saved.reviewCount,
    };
  }

  private async invalidateCatalogCache(
    productId: string,
    slug?: string | null,
  ): Promise<void> {
    try {
      await this.redis.invalidateDetail(
        CACHE.CATALOG.KEYS.PRODUCT_DETAIL(productId),
      );
      if (slug) {
        await this.redis.invalidateDetail(
          CACHE.CATALOG.KEYS.PRODUCT_DETAIL(slug),
        );
      }
      await this.redis.bumpVersion(CACHE.CATALOG.TRACKERS.SEARCH);
    } catch (error) {
      this.logger.warn(
        `Failed to invalidate catalog cache after review for product ${productId}: ${(error as Error).message}`,
      );
    }
  }
}
