import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Query,
} from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  GetProductReviewsQuery,
  type ProductReviewsView,
} from '../../application/index.js';
import {
  ListProductReviewsQueryDto,
  ProductReviewsResponseDto,
} from '../dtos/review.dto.js';
import { ReviewViewMapper } from '../mappers/review-view.mapper.js';

@ApiTags('Reviews')
@Controller('products/:productId/reviews')
export class ProductReviewsController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Lấy thống kê sao & danh sách đánh giá công khai của sản phẩm',
  })
  @ApiParam({ name: 'productId', description: 'Product ID' })
  @ApiResponse({ status: 200, type: ProductReviewsResponseDto })
  @ApiResponse({
    status: 404,
    description: 'Không tìm thấy sản phẩm (CAT-010)',
  })
  async listByProduct(
    @Param('productId') productId: string,
    @Query() query: ListProductReviewsQueryDto,
  ): Promise<ProductReviewsResponseDto> {
    const view = await this.queryBus.execute<
      GetProductReviewsQuery,
      ProductReviewsView
    >(
      new GetProductReviewsQuery(
        productId,
        query.rating,
        query.sort ?? 'newest',
        query.cursor,
        query.limit,
      ),
    );
    return ReviewViewMapper.toProductReviewsResponse(view);
  }
}
