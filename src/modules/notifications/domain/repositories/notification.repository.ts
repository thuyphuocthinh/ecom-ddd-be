import type { CursorPage } from '@/core/index.js';
import type {
  CreateNotificationDraft,
  Notification,
} from '../entities/notification.entity.js';
import type {
  NotificationCategory,
  NotificationScope,
} from '../notification.constants.js';

export interface ListNotificationsCriteria {
  userId: string;
  scope: NotificationScope;
  category?: NotificationCategory;
  unreadOnly?: boolean;
  cursor?: string;
  limit?: number;
}

export type NotificationCursorPage = CursorPage<Notification>;

export interface MarkReadResult {
  found: boolean;
  id: string;
  readAt: Date | null;
  unreadCount: number;
}

export interface MarkAllReadResult {
  updatedCount: number;
  readAt: Date;
  unreadCount: number;
}

export interface INotificationRepository {
  /**
   * Insert nhiều notification cùng lúc với ON CONFLICT ("userId", "dedupeKey") DO NOTHING RETURNING *.
   * Chỉ trả về những bản ghi THỰC SỰ vừa được insert (tránh emit WS trùng khi retry).
   */
  insertManyReturningInserted(
    drafts: readonly CreateNotificationDraft[],
  ): Promise<Notification[]>;

  listByUserKeyset(
    criteria: ListNotificationsCriteria,
  ): Promise<NotificationCursorPage>;

  countUnread(userId: string, scope: NotificationScope): Promise<number>;

  markRead(params: {
    id: string;
    userId: string;
    scope: NotificationScope;
  }): Promise<MarkReadResult>;

  markAllRead(params: {
    userId: string;
    scope: NotificationScope;
    category?: NotificationCategory;
  }): Promise<MarkAllReadResult>;
}

export const NOTIFICATION_REPOSITORY = Symbol('NOTIFICATION_REPOSITORY');
