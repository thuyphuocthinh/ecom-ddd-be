import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  buildTTL,
  CurrentUser,
  JwtAuthGuard,
  RateLimit,
  type ICurrentUser,
} from '@/core/index.js';
import {
  CreateReviewCommand,
  GetOrderReviewStatusQuery,
  type CreateReviewResult,
  type OrderReviewStatusView,
} from '../../application/index.js';
import {
  CreateReviewDto,
  CreateReviewResponseDto,
  OrderReviewStatusResponseDto,
} from '../dtos/review.dto.js';
import { ReviewViewMapper } from '../mappers/review-view.mapper.js';

@ApiTags('Reviews')
@ApiBearerAuth()
@Controller('reviews')
@UseGuards(JwtAuthGuard)
export class ReviewsController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Post()
  @RateLimit({ limit: 20, window: buildTTL('MINUTE', 1), key: 'user' })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Gửi đánh giá 1–5★ cho sản phẩm đã nhận hàng' })
  @ApiResponse({ status: 201, type: CreateReviewResponseDto })
  @ApiResponse({
    status: 404,
    description: 'Không tìm thấy item trong đơn (REV-001)',
  })
  @ApiResponse({
    status: 409,
    description: 'Chưa DELIVERED / đã đánh giá (REV-002..004)',
  })
  async create(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: CreateReviewDto,
  ): Promise<CreateReviewResponseDto> {
    const result = await this.commandBus.execute<
      CreateReviewCommand,
      CreateReviewResult
    >(
      new CreateReviewCommand(
        user.id,
        dto.orderId,
        dto.skuId,
        dto.rating,
        dto.comment,
      ),
    );
    return ReviewViewMapper.toCreateResponse(result);
  }

  @Get('orders/:orderId')
  @RateLimit({ limit: 60, window: buildTTL('MINUTE', 1), key: 'user' })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Kiểm tra trạng thái đã đánh giá của các sản phẩm trong đơn hàng',
  })
  @ApiParam({ name: 'orderId', description: 'Order ID' })
  @ApiResponse({ status: 200, type: OrderReviewStatusResponseDto })
  @ApiResponse({
    status: 404,
    description: 'Không tìm thấy đơn hàng (REV-001)',
  })
  async getOrderReviewStatus(
    @CurrentUser() user: ICurrentUser,
    @Param('orderId') orderId: string,
  ): Promise<OrderReviewStatusResponseDto> {
    const view = await this.queryBus.execute<
      GetOrderReviewStatusQuery,
      OrderReviewStatusView
    >(new GetOrderReviewStatusQuery(user.id, orderId));
    return ReviewViewMapper.toOrderStatusResponse(view);
  }
}
