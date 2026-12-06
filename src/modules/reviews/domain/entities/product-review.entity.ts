import { DomainException, ReviewErrorCodes, snowflake } from '@/core/index.js';

export const REVIEW_ID_PREFIX = 'rev_';
export const MIN_REVIEW_RATING = 1;
export const MAX_REVIEW_RATING = 5;
export const MAX_REVIEW_COMMENT_LENGTH = 1000;
export const DEFAULT_REVIEW_AUTHOR_NAME = 'Khách hàng';

export interface ProductReviewProps {
  id: string;
  productId: string;
  orderItemId: string;
  userId: string;
  authorName: string;
  variantLabel: string | null;
  rating: number;
  comment: string | null;
  createdAt: Date;
}

export interface CreateProductReviewInput {
  productId: string;
  orderItemId: string;
  userId: string;
  authorName?: string | null;
  attributes?: Record<string, unknown> | null;
  rating: number;
  comment?: string | null;
}

export function generateReviewId(): string {
  return `${REVIEW_ID_PREFIX}${snowflake.nextId()}`;
}

/** Chuẩn hóa comment tùy chọn: chuỗi rỗng hoặc toàn khoảng trắng -> null. */
export function normalizeReviewComment(comment?: string | null): string | null {
  if (typeof comment !== 'string') return null;
  const trimmed = comment.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_REVIEW_COMMENT_LENGTH) {
    throw new DomainException(
      ReviewErrorCodes.DOMAIN_EXCEPTION,
      `Nhận xét không được vượt quá ${MAX_REVIEW_COMMENT_LENGTH} ký tự`,
    );
  }
  return trimmed;
}

/** Ghép nhãn phân loại SKU từ snapshot attributes trên OrderItem (VD: "Màu: Titan · Dung lượng: 256GB"). */
export function formatVariantLabel(
  attributes?: Record<string, unknown> | null,
): string | null {
  if (!attributes || typeof attributes !== 'object') return null;
  const parts = Object.entries(attributes)
    .filter(
      ([, value]) =>
        value !== null && value !== undefined && String(value).trim() !== '',
    )
    .map(([key, value]) => `${key}: ${String(value).trim()}`);
  if (parts.length === 0) return null;
  const joined = parts.join(' · ');
  return joined.length > 255 ? joined.slice(0, 252) + '...' : joined;
}

/**
 * Pure domain entity cho một đánh giá sản phẩm (1 OrderItem đã DELIVERED = 1 Review).
 */
export class ProductReview {
  private constructor(
    public readonly id: string,
    public readonly productId: string,
    public readonly orderItemId: string,
    public readonly userId: string,
    public readonly authorName: string,
    public readonly variantLabel: string | null,
    public readonly rating: number,
    public readonly comment: string | null,
    public readonly createdAt: Date,
  ) {}

  static create(input: CreateProductReviewInput): ProductReview {
    if (
      !Number.isInteger(input.rating) ||
      input.rating < MIN_REVIEW_RATING ||
      input.rating > MAX_REVIEW_RATING
    ) {
      throw new DomainException(ReviewErrorCodes.INVALID_RATING);
    }

    const author =
      typeof input.authorName === 'string' && input.authorName.trim() !== ''
        ? input.authorName.trim().slice(0, 120)
        : DEFAULT_REVIEW_AUTHOR_NAME;

    return new ProductReview(
      generateReviewId(),
      input.productId,
      input.orderItemId,
      input.userId,
      author,
      formatVariantLabel(input.attributes),
      input.rating,
      normalizeReviewComment(input.comment),
      new Date(),
    );
  }

  static reconstitute(props: ProductReviewProps): ProductReview {
    return new ProductReview(
      props.id,
      props.productId,
      props.orderItemId,
      props.userId,
      props.authorName,
      props.variantLabel,
      props.rating,
      props.comment,
      props.createdAt,
    );
  }
}
