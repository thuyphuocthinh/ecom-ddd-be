import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentUser,
  JwtAuthGuard,
  RateLimit,
  buildTTL,
  type ICurrentUser,
} from '@/core/index.js';
import { RecentlyViewedService } from '../../application/index.js';
import { ProductResponseDto } from '../dtos/product-response.dto.js';
import {
  GetRecentlyViewedQueryDto,
  RecordRecentlyViewedDto,
  SyncRecentlyViewedDto,
} from '../dtos/recently-viewed.dto.js';
import { ProductMapper } from '../mappers/product.mapper.js';

const RATE_LIMIT = {
  limit: 60,
  window: buildTTL('MINUTE', 1),
  key: 'user',
} as const;

@ApiTags('Catalog - Recently Viewed')
@Controller('catalog/recently-viewed')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class RecentlyViewedController {
  constructor(private readonly recentlyViewedService: RecentlyViewedService) {}

  @Get()
  @ApiOperation({
    summary: 'List recently viewed published products (newest first)',
  })
  @ApiResponse({ status: 200, type: [ProductResponseDto] })
  async list(
    @CurrentUser() user: ICurrentUser,
    @Query() query: GetRecentlyViewedQueryDto,
  ): Promise<ProductResponseDto[]> {
    const result = await this.recentlyViewedService.listProducts(
      user.id,
      query.limit ?? 8,
    );
    return result.products.map((product) =>
      ProductMapper.toPublicListResponse(product, result.inStockSkuIds),
    );
  }

  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit(RATE_LIMIT)
  @ApiOperation({ summary: 'Record a product view in user history' })
  @ApiResponse({ status: 204 })
  async record(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: RecordRecentlyViewedDto,
  ): Promise<void> {
    await this.recentlyViewedService.record(user.id, dto.productId);
  }

  @Post('sync')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit(RATE_LIMIT)
  @ApiOperation({
    summary: 'Merge guest recently viewed product IDs into user history',
  })
  @ApiResponse({ status: 204 })
  async sync(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: SyncRecentlyViewedDto,
  ): Promise<void> {
    await this.recentlyViewedService.sync(user.id, dto.productIds);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit(RATE_LIMIT)
  @ApiOperation({ summary: 'Clear user recently viewed history' })
  @ApiResponse({ status: 204 })
  async clear(@CurrentUser() user: ICurrentUser): Promise<void> {
    await this.recentlyViewedService.clear(user.id);
  }
}
