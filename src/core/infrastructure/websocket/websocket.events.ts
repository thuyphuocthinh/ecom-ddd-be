import type { Permission } from '../../domain/types/permissions.js';
import type { ICurrentUser } from '../../http/decorators/current-user.decorator.js';
import type { ProblemDetailsResponse } from '../../http/types/problem-details.js';

export const WS_NAMESPACE = '/realtime';

export const SystemWsEvent = {
  READY: 'system:ready',
  HEARTBEAT: 'system:heartbeat',
  FORCE_LOGOUT: 'system:force_logout',
  EXCEPTION: 'system:exception',
} as const;

export const WsRoom = {
  user: (userId: string) => `user_${userId}`,
  session: (sid: string) => `session_${sid}`,
  permission: (permission: Permission | string) => `perm_${permission}`,
} as const;

/**
 * Metadata gọn nhẹ gắn vào `socket.data`:
 * - KHÔNG lưu raw JWT token
 * - KHÔNG cache stale permissions
 */
export interface WsClientMeta {
  user: ICurrentUser;
  tokenExp: number;
}

/** Envelope chuẩn cho MỌI event đẩy từ Server -> Client */
export interface WsEventEnvelope<T> {
  event: string;
  data: T;
  timestamp: string;
  traceId: string;
}

/** Ack chuẩn cho MỌI lệnh Client -> Server (heartbeat...) */
export type WsAckResponse<T = null> =
  | { ok: true; data: T; timestamp: string }
  | { ok: false; error: ProblemDetailsResponse };

export function wsOk<T>(data: T): WsAckResponse<T> {
  return { ok: true, data, timestamp: new Date().toISOString() };
}

/**
 * Registry trung tâm Server -> Client event payloads.
 * Mở rộng theo Open-Closed bằng TypeScript `declare module` ở từng domain module:
 * - Thêm event mới cho `support`, `orders`, `payments`, `notifications`...
 *   KHÔNG cần sửa bất kỳ dòng nào trong `src/core/infrastructure/websocket/`.
 */
export interface WsServerEventMap {
  [SystemWsEvent.READY]: { userId: string; connectedAt: string };
  [SystemWsEvent.FORCE_LOGOUT]: {
    reason: 'SESSION_REVOKED' | 'LOGOUT_ALL' | 'TOKEN_EXPIRED';
  };
  [SystemWsEvent.EXCEPTION]: ProblemDetailsResponse;
}

export type WsServerEventName = keyof WsServerEventMap & string;
export type WsServerEventPayload<E extends WsServerEventName> =
  WsServerEventMap[E];

export const WEBSOCKET_DISPATCHER = Symbol('WEBSOCKET_DISPATCHER');

export interface IWebSocketDispatcher {
  emitToRoom<E extends WsServerEventName>(
    room: string,
    event: E,
    data: WsServerEventPayload<E>,
  ): void;
  emitToRooms<E extends WsServerEventName>(
    rooms: readonly string[],
    event: E,
    data: WsServerEventPayload<E>,
    options?: { excludeRooms?: readonly string[] },
  ): void;
  emitToUser<E extends WsServerEventName>(
    userId: string,
    event: E,
    data: WsServerEventPayload<E>,
  ): void;
  emitToUsers<E extends WsServerEventName>(
    userIds: readonly string[],
    event: E,
    data: WsServerEventPayload<E>,
  ): void;
  emitToPermission<E extends WsServerEventName>(
    permission: Permission,
    event: E,
    data: WsServerEventPayload<E>,
  ): void;
}
