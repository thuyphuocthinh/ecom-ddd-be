import { Inject } from '@nestjs/common';
import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import {
  CatalogErrorCodes,
  CoreErrorCodes,
  CursorTokenUtil,
  DomainException,
  type CursorPageMeta,
} from '@/core/index.js';
import {
  REVIEW_REPOSITORY,
  type IReviewRepository,
  type ProductReview,
  type ProductReviewSummary,
} from '../../domain/index.js';
import { GetProductReviewsQuery } from './get-product-reviews.query.js';

export interface ProductReviewsView {
  summary: ProductReviewSummary;
  items: ProductReview[];
  meta: CursorPageMeta;
}

@QueryHandler(GetProductReviewsQuery)
export class GetProductReviewsHandler implements IQueryHandler<
  GetProductReviewsQuery,
  ProductReviewsView
> {
  constructor(
    @Inject(REVIEW_REPOSITORY)
    private readonly reviewRepo: IReviewRepository,
  ) {}

  async execute(query: GetProductReviewsQuery): Promise<ProductReviewsView> {
    const filterHash = CursorTokenUtil.computeFilterHash({
      productId: query.productId,
      rating: query.rating,
      sort: query.sort,
    });

    const parsedCursor = CursorTokenUtil.parse<string>(query.cursor, {
      expectedFilterHash: filterHash,
    });

    if (parsedCursor && !parsedCursor.createdAt) {
      throw new DomainException(
        CoreErrorCodes.VALIDATION_ERROR,
        'Mã con trỏ (cursor) không hợp lệ',
      );
    }

    const [summary, page] = await Promise.all([
      this.reviewRepo.getProductSummary(query.productId),
      this.reviewRepo.listByProductKeyset({
        productId: query.productId,
        rating: query.rating,
        sort: query.sort,
        cursor: parsedCursor
          ? {
              id: parsedCursor.id,
              createdAt: parsedCursor.createdAt!,
              rating: 0,
            }
          : undefined,
        limit: query.limit,
      }),
    ]);

    if (!summary) {
      throw new DomainException(CatalogErrorCodes.PRODUCT_NOT_FOUND);
    }

    const lastItem = page.items[page.items.length - 1];
    const nextCursor =
      page.hasMore && lastItem
        ? CursorTokenUtil.encode({
            id: lastItem.id,
            createdAt: lastItem.createdAt.toISOString(),
            filterHash,
          })
        : null;

    return {
      summary,
      items: page.items,
      meta: {
        hasMore: page.hasMore,
        nextCursor,
      },
    };
  }
}
