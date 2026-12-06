import type { ProductReview } from '../entities/product-review.entity.js';

export type ReviewSortOption = 'newest' | 'rating_desc' | 'rating_asc';

export interface RatingBreakdown {
  1: number;
  2: number;
  3: number;
  4: number;
  5: number;
}

export interface ProductReviewSummary {
  ratingAvg: number;
  reviewCount: number;
  breakdown: RatingBreakdown;
}

export interface CreateReviewContext {
  orderItemId: string;
  orderStatus: string;
  orderUserId: string;
  skuId: string;
  productId: string | null;
  attributes: Record<string, unknown> | null;
  authorName: string | null;
}

export interface CreateReviewPersistenceResult {
  review: ProductReview;
  ratingAvg: number;
  reviewCount: number;
  productSlug?: string | null;
}

export interface ListProductReviewsCriteria {
  productId: string;
  rating?: number;
  sort: ReviewSortOption;
  cursor?: {
    id: string;
    createdAt: Date;
    rating: number;
  };
  limit: number;
}

export interface ProductReviewPage {
  items: ProductReview[];
  hasMore: boolean;
}

export interface OrderItemReviewLookup {
  skuId: string;
  reviewed: boolean;
  review: ProductReview | null;
}

export interface OrderReviewStatusResult {
  orderFound: boolean;
  orderUserId: string | null;
  orderStatus: string | null;
  items: OrderItemReviewLookup[];
}

export interface IReviewRepository {
  /** Tìm ngữ cảnh OrderItem + Order + Sku + User cho CreateReviewHandler. */
  findCreateContext(
    orderId: string,
    skuId: string,
  ): Promise<CreateReviewContext | null>;

  /**
   * Trong 1 PostgreSQL Transaction:
   * 1. INSERT ProductReview (bắt unique orderItemId -> REV-003)
   * 2. Tính lại AVG(rating) & COUNT(*) cập nhật Product
   * 3. Ghi OutboxEvent ('product.updated') để đồng bộ Elasticsearch
   */
  createAndRecalculate(
    review: ProductReview,
  ): Promise<CreateReviewPersistenceResult>;

  /** Đọc ratingAvg & reviewCount từ Product + breakdown 1..5 sao bằng GROUP BY. */
  getProductSummary(productId: string): Promise<ProductReviewSummary | null>;

  /** Phân trang keyset danh sách review của sản phẩm (limit + 1). */
  listByProductKeyset(
    criteria: ListProductReviewsCriteria,
  ): Promise<ProductReviewPage>;

  /** Trả về trạng thái đã đánh giá hay chưa của từng dòng sản phẩm trong 1 đơn hàng. */
  getOrderReviewStatus(orderId: string): Promise<OrderReviewStatusResult>;
}

export const REVIEW_REPOSITORY = Symbol('REVIEW_REPOSITORY');
