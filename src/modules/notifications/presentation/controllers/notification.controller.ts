import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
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
import { NotificationQueryService } from '../../application/index.js';
import { NotificationScope } from '../../domain/index.js';
import {
  ListNotificationsQueryDto,
  MarkAllNotificationsReadResponseDto,
  MarkNotificationReadResponseDto,
  NotificationListResponseDto,
  ReadAllNotificationsDto,
  UnreadCountResponseDto,
} from '../dtos/notification.dto.js';
import {
  NotificationViewMapper,
  type NotificationListResponse,
} from '../mappers/notification-view.mapper.js';

const NOTIFICATION_READ_LIMIT = {
  limit: 60,
  window: buildTTL('MINUTE', 1),
  key: 'user',
} as const;

const NOTIFICATION_WRITE_LIMIT = {
  limit: 30,
  window: buildTTL('MINUTE', 1),
  key: 'user',
} as const;

@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationController {
  constructor(private readonly queryService: NotificationQueryService) {}

  @Get()
  @RateLimit(NOTIFICATION_READ_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Danh sách thông báo Storefront (Keyset pagination)',
  })
  @ApiResponse({ status: 200, type: NotificationListResponseDto })
  async list(
    @CurrentUser() user: ICurrentUser,
    @Query() query: ListNotificationsQueryDto,
  ): Promise<NotificationListResponse> {
    const page = await this.queryService.list({
      userId: user.id,
      scope: NotificationScope.CUSTOMER,
      category: query.category,
      unreadOnly: query.unreadOnly,
      cursor: query.cursor,
      limit: query.limit,
    });
    return NotificationViewMapper.toListResponse(page);
  }

  @Get('unread-count')
  @RateLimit(NOTIFICATION_READ_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đếm số thông báo Storefront chưa đọc' })
  @ApiResponse({ status: 200, type: UnreadCountResponseDto })
  async unreadCount(
    @CurrentUser() user: ICurrentUser,
  ): Promise<UnreadCountResponseDto> {
    const unreadCount = await this.queryService.getUnreadCount(
      user.id,
      NotificationScope.CUSTOMER,
    );
    return { unreadCount };
  }

  @Patch(':id/read')
  @RateLimit(NOTIFICATION_WRITE_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đánh dấu một thông báo Storefront đã đọc' })
  @ApiParam({ name: 'id', description: 'Notification ID' })
  @ApiResponse({ status: 200, type: MarkNotificationReadResponseDto })
  @ApiResponse({ status: 404, description: 'Notification not found (NTF-001)' })
  markRead(
    @CurrentUser() user: ICurrentUser,
    @Param('id') id: string,
  ): Promise<MarkNotificationReadResponseDto> {
    return this.queryService.markRead({
      id,
      userId: user.id,
      scope: NotificationScope.CUSTOMER,
    });
  }

  @Post('read-all')
  @RateLimit(NOTIFICATION_WRITE_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đánh dấu tất cả thông báo Storefront đã đọc' })
  @ApiResponse({ status: 200, type: MarkAllNotificationsReadResponseDto })
  markAllRead(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: ReadAllNotificationsDto,
  ): Promise<MarkAllNotificationsReadResponseDto> {
    return this.queryService.markAllRead({
      userId: user.id,
      scope: NotificationScope.CUSTOMER,
      category: dto.category,
    });
  }
}
