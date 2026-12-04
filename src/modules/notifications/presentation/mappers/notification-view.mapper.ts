import type {
  Notification,
  NotificationCursorPage,
  NotificationScope,
} from '../../domain/index.js';

export interface NotificationViewResponse {
  id: string;
  scope: NotificationScope;
  category: string;
  type: string;
  targetType: string;
  targetId: string;
  title: string;
  body: string;
  payload: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationListResponse {
  data: NotificationViewResponse[];
  meta: NotificationCursorPage['meta'];
}

export class NotificationViewMapper {
  static toView(notification: Notification): NotificationViewResponse {
    return {
      id: notification.id,
      scope: notification.scope,
      category: notification.category,
      type: notification.type,
      targetType: notification.targetType,
      targetId: notification.targetId,
      title: notification.title,
      body: notification.body,
      payload: notification.payload,
      readAt: notification.readAt ? notification.readAt.toISOString() : null,
      createdAt: notification.createdAt.toISOString(),
    };
  }

  static toListResponse(
    page: NotificationCursorPage,
  ): NotificationListResponse {
    return {
      data: page.data.map((item) => NotificationViewMapper.toView(item)),
      meta: page.meta,
    };
  }
}
