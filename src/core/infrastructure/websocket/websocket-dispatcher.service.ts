import { Injectable, Logger } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { randomUUID } from 'node:crypto';
import type { Permission } from '../../domain/types/permissions.js';
import {
  WsRoom,
  type IWebSocketDispatcher,
  type WsEventEnvelope,
  type WsServerEventName,
  type WsServerEventPayload,
} from './websocket.events.js';
import { AppWebSocketGateway } from './websocket.gateway.js';

@Injectable()
export class WebSocketDispatcherService implements IWebSocketDispatcher {
  private readonly logger = new Logger(WebSocketDispatcherService.name);

  constructor(
    private readonly gateway: AppWebSocketGateway,
    private readonly cls: ClsService,
  ) {}

  emitToRoom<E extends WsServerEventName>(
    room: string,
    event: E,
    data: WsServerEventPayload<E>,
  ): void {
    this.emitToRooms([room], event, data);
  }

  emitToRooms<E extends WsServerEventName>(
    rooms: readonly string[],
    event: E,
    data: WsServerEventPayload<E>,
    options?: { excludeRooms?: readonly string[] },
  ): void {
    const server = this.gateway.server;
    if (!server || rooms.length === 0) return;

    const envelope: WsEventEnvelope<WsServerEventPayload<E>> = {
      event,
      data,
      timestamp: new Date().toISOString(),
      traceId: this.cls.getId() || randomUUID(),
    };

    try {
      let emitter = server.to([...rooms]);
      if (options?.excludeRooms?.length) {
        emitter = emitter.except([...options.excludeRooms]);
      }
      emitter.emit(event, envelope);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`WS emit failed (${event}): ${msg}`);
    }
  }

  emitToUser<E extends WsServerEventName>(
    userId: string,
    event: E,
    data: WsServerEventPayload<E>,
  ): void {
    this.emitToRoom(WsRoom.user(userId), event, data);
  }

  emitToUsers<E extends WsServerEventName>(
    userIds: readonly string[],
    event: E,
    data: WsServerEventPayload<E>,
  ): void {
    if (userIds.length === 0) return;
    this.emitToRooms(userIds.map(WsRoom.user), event, data);
  }

  emitToPermission<E extends WsServerEventName>(
    permission: Permission,
    event: E,
    data: WsServerEventPayload<E>,
  ): void {
    this.emitToRoom(WsRoom.permission(permission), event, data);
  }
}
