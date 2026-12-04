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
  Roles,
  RolesGuard,
  type ICurrentUser,
} from '@/core/index.js';
import { NotificationQueryService } from '../../application/index.js';
import {
  NotificationScope,
  STAFF_NOTIFICATION_ROLES,
} from '../../domain/index.js';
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

const ADMIN_NOTIFICATION_READ_LIMIT = {
  limit: 60,
  window: buildTTL('MINUTE', 1),
  key: 'user',
} as const;

const ADMIN_NOTIFICATION_WRITE_LIMIT = {
  limit: 30,
  window: buildTTL('MINUTE', 1),
  key: 'user',
} as const;

@ApiTags('Admin - Notifications')
@ApiBearerAuth()
@Controller('admin/notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...STAFF_NOTIFICATION_ROLES)
export class AdminNotificationController {
  constructor(private readonly queryService: NotificationQueryService) {}

  @Get()
  @RateLimit(ADMIN_NOTIFICATION_READ_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Danh sách thông báo Admin Portal (Keyset pagination)',
  })
  @ApiResponse({ status: 200, type: NotificationListResponseDto })
  async list(
    @CurrentUser() staff: ICurrentUser,
    @Query() query: ListNotificationsQueryDto,
  ): Promise<NotificationListResponse> {
    const page = await this.queryService.list({
      userId: staff.id,
      scope: NotificationScope.ADMIN,
      category: query.category,
      unreadOnly: query.unreadOnly,
      cursor: query.cursor,
      limit: query.limit,
    });
    return NotificationViewMapper.toListResponse(page);
  }

  @Get('unread-count')
  @RateLimit(ADMIN_NOTIFICATION_READ_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đếm số thông báo Admin chưa đọc' })
  @ApiResponse({ status: 200, type: UnreadCountResponseDto })
  async unreadCount(
    @CurrentUser() staff: ICurrentUser,
  ): Promise<UnreadCountResponseDto> {
    const unreadCount = await this.queryService.getUnreadCount(
      staff.id,
      NotificationScope.ADMIN,
    );
    return { unreadCount };
  }

  @Patch(':id/read')
  @RateLimit(ADMIN_NOTIFICATION_WRITE_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đánh dấu một thông báo Admin đã đọc' })
  @ApiParam({ name: 'id', description: 'Notification ID' })
  @ApiResponse({ status: 200, type: MarkNotificationReadResponseDto })
  @ApiResponse({ status: 404, description: 'Notification not found (NTF-001)' })
  markRead(
    @CurrentUser() staff: ICurrentUser,
    @Param('id') id: string,
  ): Promise<MarkNotificationReadResponseDto> {
    return this.queryService.markRead({
      id,
      userId: staff.id,
      scope: NotificationScope.ADMIN,
    });
  }

  @Post('read-all')
  @RateLimit(ADMIN_NOTIFICATION_WRITE_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đánh dấu tất cả thông báo Admin đã đọc' })
  @ApiResponse({ status: 200, type: MarkAllNotificationsReadResponseDto })
  markAllRead(
    @CurrentUser() staff: ICurrentUser,
    @Body() dto: ReadAllNotificationsDto,
  ): Promise<MarkAllNotificationsReadResponseDto> {
    return this.queryService.markAllRead({
      userId: staff.id,
      scope: NotificationScope.ADMIN,
      category: dto.category,
    });
  }
}
