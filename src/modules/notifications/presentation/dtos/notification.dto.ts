import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { WithCursorPagination } from '@/core/index.js';
import {
  ALL_NOTIFICATION_CATEGORIES,
  NotificationScope,
  type NotificationCategory,
} from '../../domain/index.js';

function parseQueryBoolean(value: unknown): unknown {
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return value;
}

export class ListNotificationsQueryDto extends WithCursorPagination(class {}) {
  @ApiPropertyOptional({
    enum: ALL_NOTIFICATION_CATEGORIES,
    description: 'Lọc theo nhóm thông báo (ORDER, SUPPORT, VOUCHER)',
  })
  @IsOptional()
  @IsIn(ALL_NOTIFICATION_CATEGORIES)
  category?: NotificationCategory;

  @ApiPropertyOptional({
    type: Boolean,
    description: 'Chỉ lấy thông báo chưa đọc',
  })
  @IsOptional()
  @Transform(({ value }) => parseQueryBoolean(value))
  @IsBoolean()
  unreadOnly?: boolean;
}

export class ReadAllNotificationsDto {
  @ApiPropertyOptional({
    enum: ALL_NOTIFICATION_CATEGORIES,
    description: 'Đánh dấu đã đọc tất cả trong một nhóm cụ thể (tùy chọn)',
  })
  @IsOptional()
  @IsIn(ALL_NOTIFICATION_CATEGORIES)
  category?: NotificationCategory;
}

export class NotificationViewDto {
  @ApiProperty({ example: 'ntf_7312849102938471' })
  id!: string;

  @ApiProperty({ enum: Object.values(NotificationScope) })
  scope!: NotificationScope;

  @ApiProperty({ example: 'ORDER' })
  category!: string;

  @ApiProperty({ example: 'ORDER_SHIPPING' })
  type!: string;

  @ApiProperty({ example: 'ORDER' })
  targetType!: string;

  @ApiProperty({ example: 'ord_7312840000112233' })
  targetId!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  body!: string;

  @ApiProperty({ type: 'object', additionalProperties: true })
  payload!: Record<string, unknown>;

  @ApiPropertyOptional({ type: String, nullable: true })
  readAt!: string | null;

  @ApiProperty()
  createdAt!: string;
}

export class NotificationListMetaDto {
  @ApiProperty()
  hasMore!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  nextCursor!: string | null;
}

export class NotificationListResponseDto {
  @ApiProperty({ type: [NotificationViewDto] })
  data!: NotificationViewDto[];

  @ApiProperty({ type: NotificationListMetaDto })
  meta!: NotificationListMetaDto;
}

export class UnreadCountResponseDto {
  @ApiProperty()
  unreadCount!: number;
}

export class MarkNotificationReadResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  readAt!: string;

  @ApiProperty()
  unreadCount!: number;
}

export class MarkAllNotificationsReadResponseDto {
  @ApiProperty()
  updatedCount!: number;

  @ApiProperty()
  readAt!: string;

  @ApiProperty()
  unreadCount!: number;
}
