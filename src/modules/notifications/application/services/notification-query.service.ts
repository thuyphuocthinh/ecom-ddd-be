import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  DomainException,
  NotificationErrorCodes,
  WEBSOCKET_DISPATCHER,
  type IWebSocketDispatcher,
} from '@/core/index.js';
import {
  NOTIFICATION_REPOSITORY,
  type INotificationRepository,
  type ListNotificationsCriteria,
  type NotificationCategory,
  type NotificationCursorPage,
  type NotificationScope,
} from '../../domain/index.js';
import { NotificationWsEvent } from '../../presentation/realtime/notification-ws.events.js';

@Injectable()
export class NotificationQueryService {
  constructor(
    @Inject(NOTIFICATION_REPOSITORY)
    private readonly notifications: INotificationRepository,
    @Optional()
    @Inject(WEBSOCKET_DISPATCHER)
    private readonly wsDispatcher?: IWebSocketDispatcher,
  ) {}

  list(criteria: ListNotificationsCriteria): Promise<NotificationCursorPage> {
    return this.notifications.listByUserKeyset(criteria);
  }

  getUnreadCount(userId: string, scope: NotificationScope): Promise<number> {
    return this.notifications.countUnread(userId, scope);
  }

  async markRead(params: {
    id: string;
    userId: string;
    scope: NotificationScope;
  }): Promise<{ id: string; readAt: string; unreadCount: number }> {
    const result = await this.notifications.markRead(params);
    if (!result.found || !result.readAt) {
      throw new DomainException(NotificationErrorCodes.NOTIFICATION_NOT_FOUND);
    }

    const readAtIso = result.readAt.toISOString();
    this.wsDispatcher?.emitToUser(params.userId, NotificationWsEvent.READ, {
      scope: params.scope,
      notificationId: result.id,
      readAt: readAtIso,
      unreadCount: result.unreadCount,
    });

    return {
      id: result.id,
      readAt: readAtIso,
      unreadCount: result.unreadCount,
    };
  }

  async markAllRead(params: {
    userId: string;
    scope: NotificationScope;
    category?: NotificationCategory;
  }): Promise<{ updatedCount: number; readAt: string; unreadCount: number }> {
    const result = await this.notifications.markAllRead(params);
    const readAtIso = result.readAt.toISOString();

    if (result.updatedCount > 0) {
      this.wsDispatcher?.emitToUser(
        params.userId,
        NotificationWsEvent.READ_ALL,
        {
          scope: params.scope,
          category: params.category ?? null,
          readAt: readAtIso,
          unreadCount: result.unreadCount,
        },
      );
    }

    return {
      updatedCount: result.updatedCount,
      readAt: readAtIso,
      unreadCount: result.unreadCount,
    };
  }
}
