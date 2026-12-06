import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { WithCursorPagination } from '@/core/index.js';
import {
  MAX_REVIEW_COMMENT_LENGTH,
  MAX_REVIEW_RATING,
  MIN_REVIEW_RATING,
  type ReviewSortOption,
} from '../../domain/index.js';

export class CreateReviewDto {
  @ApiProperty({ description: 'ID đơn hàng đã giao thành công' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  orderId!: string;

  @ApiProperty({ description: 'ID SKU của sản phẩm trong đơn hàng' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  skuId!: string;

  @ApiProperty({ minimum: 1, maximum: 5, example: 5 })
  @IsInt()
  @Min(MIN_REVIEW_RATING)
  @Max(MAX_REVIEW_RATING)
  rating!: number;

  @ApiPropertyOptional({
    maxLength: MAX_REVIEW_COMMENT_LENGTH,
    description: 'Nhận xét văn bản (tùy chọn)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_REVIEW_COMMENT_LENGTH)
  comment?: string;
}

export class ProductReviewsFilterDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(MIN_REVIEW_RATING)
  @Max(MAX_REVIEW_RATING)
  rating?: number;

  @ApiPropertyOptional({
    enum: ['newest', 'rating_desc', 'rating_asc'],
    default: 'newest',
  })
  @IsOptional()
  @IsIn(['newest', 'rating_desc', 'rating_asc'])
  sort?: ReviewSortOption = 'newest';
}

export class ListProductReviewsQueryDto extends WithCursorPagination(
  ProductReviewsFilterDto,
) {}

export class ReviewItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  productId!: string;

  @ApiProperty()
  authorName!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  variantLabel!: string | null;

  @ApiProperty({ minimum: 1, maximum: 5 })
  rating!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  comment!: string | null;

  @ApiProperty({ example: true })
  verifiedPurchase!: true;

  @ApiProperty()
  createdAt!: string;
}

export class RatingBreakdownDto {
  @ApiProperty()
  1!: number;

  @ApiProperty()
  2!: number;

  @ApiProperty()
  3!: number;

  @ApiProperty()
  4!: number;

  @ApiProperty()
  5!: number;
}

export class ProductReviewSummaryDto {
  @ApiProperty()
  ratingAvg!: number;

  @ApiProperty()
  reviewCount!: number;

  @ApiProperty({ type: RatingBreakdownDto })
  breakdown!: RatingBreakdownDto;
}

export class ReviewCursorMetaDto {
  @ApiProperty()
  hasMore!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  nextCursor!: string | null;
}

export class CreateReviewResponseDto {
  @ApiProperty({ type: ReviewItemDto })
  review!: ReviewItemDto;

  @ApiProperty()
  ratingAvg!: number;

  @ApiProperty()
  reviewCount!: number;
}

export class OrderItemReviewStatusDto {
  @ApiProperty()
  skuId!: string;

  @ApiProperty()
  reviewed!: boolean;

  @ApiPropertyOptional({ type: ReviewItemDto, nullable: true })
  review!: ReviewItemDto | null;
}

export class OrderReviewStatusResponseDto {
  @ApiProperty()
  orderId!: string;

  @ApiProperty()
  orderStatus!: string;

  @ApiProperty({ type: [OrderItemReviewStatusDto] })
  items!: OrderItemReviewStatusDto[];
}

export class ProductReviewsResponseDto {
  @ApiProperty({ type: ProductReviewSummaryDto })
  summary!: ProductReviewSummaryDto;

  @ApiProperty({ type: [ReviewItemDto] })
  items!: ReviewItemDto[];

  @ApiProperty({ type: ReviewCursorMetaDto })
  meta!: ReviewCursorMetaDto;
}
