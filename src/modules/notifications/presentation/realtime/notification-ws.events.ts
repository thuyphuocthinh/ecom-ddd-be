import type { NotificationScope } from '../../domain/index.js';
import type { NotificationViewResponse } from '../mappers/notification-view.mapper.js';

export const NotificationWsEvent = {
  NEW: 'notification:new',
  READ: 'notification:read',
  READ_ALL: 'notification:read_all',
} as const;

export interface NotificationNewWsPayload {
  notification: NotificationViewResponse;
}

export interface NotificationReadWsPayload {
  scope: NotificationScope;
  notificationId: string;
  readAt: string;
  unreadCount: number;
}

export interface NotificationReadAllWsPayload {
  scope: NotificationScope;
  category: string | null;
  readAt: string;
  unreadCount: number;
}

declare module '@/core/infrastructure/websocket/websocket.events.js' {
  interface WsServerEventMap {
    [NotificationWsEvent.NEW]: NotificationNewWsPayload;
    [NotificationWsEvent.READ]: NotificationReadWsPayload;
    [NotificationWsEvent.READ_ALL]: NotificationReadAllWsPayload;
  }
}
