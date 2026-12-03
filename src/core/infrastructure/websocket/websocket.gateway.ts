import { Logger, UseFilters, UsePipes, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { UserRole } from '@prisma/client';
import type { Server, Socket } from 'socket.io';
import { DomainException } from '../../domain/exceptions/domain.exception.js';
import { AuthErrorCodes } from '../../domain/exceptions/error-codes.js';
import { Permission } from '../../domain/types/permissions.js';
import type { ICurrentUser } from '../../http/decorators/current-user.decorator.js';
import { createValidationExceptionFactory } from '../../http/validation/validation-exception.factory.js';
import { RolePermissionCacheService } from '../redis/role-permission-cache.service.js';
import { TokenStore } from '../redis/token/token.store.js';
import { WebsocketExceptionsFilter } from './filters/ws-exception.filter.js';
import {
  SystemWsEvent,
  WS_NAMESPACE,
  wsOk,
  WsRoom,
  type WsAckResponse,
  type WsClientMeta,
} from './websocket.events.js';

interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  ver: number;
  sid?: string;
  exp?: number;
}

const ALL_PERMISSIONS = Object.values(Permission);

type AuthenticatedSocket = Socket<
  Record<string, (...args: unknown[]) => void>,
  Record<string, (...args: unknown[]) => void>,
  Record<string, never>,
  WsClientMeta
>;

@WebSocketGateway({
  namespace: WS_NAMESPACE,
  cors: {
    origin: process.env.CORS_ORIGINS
      ? process.env.CORS_ORIGINS.split(',').map((o) => o.trim())
      : true,
    credentials: false,
  },
  pingInterval: 30_000,
  pingTimeout: 20_000,
})
@UseFilters(new WebsocketExceptionsFilter())
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: createValidationExceptionFactory(),
  }),
)
export class AppWebSocketGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(AppWebSocketGateway.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly tokenStore: TokenStore,
    private readonly rolePermissionCache: RolePermissionCacheService,
  ) {
    // Auto-kick đồng bộ trên MỌI instance qua RedisIoAdapter (0 in-memory Map!)
    this.tokenStore.onRevoke((sessionIds) => {
      for (const sid of sessionIds) {
        const room = WsRoom.session(sid);
        this.server?.to(room).emit(SystemWsEvent.FORCE_LOGOUT, {
          event: SystemWsEvent.FORCE_LOGOUT,
          data: { reason: 'SESSION_REVOKED' },
          timestamp: new Date().toISOString(),
          traceId: sid,
        });
        this.server?.in(room).disconnectSockets(true);
      }
    });

    this.tokenStore.onBumpVersion((userId) => {
      const room = WsRoom.user(userId);
      this.server?.to(room).emit(SystemWsEvent.FORCE_LOGOUT, {
        event: SystemWsEvent.FORCE_LOGOUT,
        data: { reason: 'LOGOUT_ALL' },
        timestamp: new Date().toISOString(),
        traceId: userId,
      });
      this.server?.in(room).disconnectSockets(true);
    });
  }

  async handleConnection(client: AuthenticatedSocket): Promise<void> {
    try {
      const token = this.extractToken(client);
      const { user, tokenExp } = await this.verifyHandshakeToken(token);
      const permissions = await this.resolvePermissions(user.role);

      client.data.user = user;
      client.data.tokenExp = tokenExp;

      await client.join([
        WsRoom.user(user.id),
        WsRoom.session(user.sid!),
        ...permissions.map((p) => WsRoom.permission(p)),
      ]);

      client.emit(SystemWsEvent.READY, {
        event: SystemWsEvent.READY,
        data: { userId: user.id, connectedAt: new Date().toISOString() },
        timestamp: new Date().toISOString(),
        traceId: client.id,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`WS auth rejected (${client.id}): ${msg}`);
      client.disconnect(true);
    }
  }

  handleDisconnect(client: AuthenticatedSocket): void {
    client.removeAllListeners();
  }

  @SubscribeMessage(SystemWsEvent.HEARTBEAT)
  async handleHeartbeat(
    @ConnectedSocket() client: AuthenticatedSocket,
  ): Promise<WsAckResponse<{ alive: true }>> {
    const meta = client.data;
    if (!meta?.user?.sid) {
      client.disconnect(true);
      throw new DomainException(AuthErrorCodes.UNAUTHORIZED_ACCESS);
    }
    if (meta.tokenExp * 1000 <= Date.now()) {
      client.disconnect(true);
      throw new DomainException(AuthErrorCodes.TOKEN_EXPIRED);
    }
    await this.assertSessionActive(meta.user);
    return wsOk({ alive: true });
  }

  private async resolvePermissions(role: UserRole): Promise<string[]> {
    // Khớp 100% logic PermissionsGuard: SUPER_ADMIN & ADMIN có toàn quyền
    if (role === UserRole.SUPER_ADMIN || role === UserRole.ADMIN) {
      return [...ALL_PERMISSIONS];
    }
    if (role === UserRole.CUSTOMER) {
      return [];
    }
    const permSet = await this.rolePermissionCache.getPermissions(role);
    return [...permSet];
  }

  private extractToken(client: Socket): string {
    const authToken = (client.handshake.auth as { token?: unknown })?.token;
    if (typeof authToken === 'string' && authToken.trim()) {
      return authToken.replace(/^Bearer\s+/i, '').trim();
    }
    const header = client.handshake.headers.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      return header.slice(7).trim();
    }
    throw new DomainException(AuthErrorCodes.UNAUTHORIZED_ACCESS);
  }

  private async verifyHandshakeToken(
    token: string,
  ): Promise<{ user: ICurrentUser; tokenExp: number }> {
    const payload =
      await this.jwtService.verifyAsync<AccessTokenPayload>(token);
    if (!payload.sub || !payload.sid || !payload.exp) {
      throw new DomainException(AuthErrorCodes.UNAUTHORIZED_ACCESS);
    }
    const user: ICurrentUser = {
      id: payload.sub,
      role: payload.role,
      ver: payload.ver,
      sid: payload.sid,
    };
    await this.assertSessionActive(user);
    return { user, tokenExp: payload.exp };
  }

  private async assertSessionActive(user: ICurrentUser): Promise<void> {
    const [isRevoked, currentVersion] = await Promise.all([
      this.tokenStore.isSessionRevoked(user.sid!),
      this.tokenStore.getTokenVersion(user.id),
    ]);
    if (isRevoked) throw new DomainException(AuthErrorCodes.TOKEN_REVOKED);
    if ((user.ver ?? 0) < currentVersion) {
      throw new DomainException(AuthErrorCodes.UNAUTHORIZED_ACCESS);
    }
  }
}
