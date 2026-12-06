import type {
  CreateReviewResult,
  OrderReviewStatusView,
  ProductReviewsView,
} from '../../application/index.js';
import type { ProductReview } from '../../domain/index.js';
import type {
  CreateReviewResponseDto,
  OrderReviewStatusResponseDto,
  ProductReviewsResponseDto,
  ReviewItemDto,
} from '../dtos/review.dto.js';

export class ReviewViewMapper {
  static toItem(review: ProductReview): ReviewItemDto {
    return {
      id: review.id,
      productId: review.productId,
      authorName: review.authorName,
      variantLabel: review.variantLabel,
      rating: review.rating,
      comment: review.comment,
      verifiedPurchase: true,
      createdAt: review.createdAt.toISOString(),
    };
  }

  static toCreateResponse(result: CreateReviewResult): CreateReviewResponseDto {
    return {
      review: ReviewViewMapper.toItem(result.review),
      ratingAvg: result.ratingAvg,
      reviewCount: result.reviewCount,
    };
  }

  static toOrderStatusResponse(
    view: OrderReviewStatusView,
  ): OrderReviewStatusResponseDto {
    return {
      orderId: view.orderId,
      orderStatus: view.orderStatus,
      items: view.items.map((item) => ({
        skuId: item.skuId,
        reviewed: item.reviewed,
        review: item.review ? ReviewViewMapper.toItem(item.review) : null,
      })),
    };
  }

  static toProductReviewsResponse(
    view: ProductReviewsView,
  ): ProductReviewsResponseDto {
    return {
      summary: view.summary,
      items: view.items.map((item) => ReviewViewMapper.toItem(item)),
      meta: view.meta,
    };
  }
}
