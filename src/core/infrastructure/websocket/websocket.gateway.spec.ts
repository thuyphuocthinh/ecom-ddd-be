import { UserRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { DomainException } from '../../domain/exceptions/domain.exception.js';
import { AuthErrorCodes } from '../../domain/exceptions/error-codes.js';
import { Permission } from '../../domain/types/permissions.js';
import { SystemWsEvent, WsRoom } from './websocket.events.js';
import { AppWebSocketGateway } from './websocket.gateway.js';

function createGatewayFixture() {
  let revokeCb: ((sids: string[]) => void) | undefined;
  let bumpCb: ((userId: string) => void) | undefined;

  const jwtService = {
    verifyAsync: vi.fn(),
  };
  const tokenStore = {
    onRevoke: vi.fn((cb: (sids: string[]) => void) => {
      revokeCb = cb;
    }),
    onBumpVersion: vi.fn((cb: (userId: string) => void) => {
      bumpCb = cb;
    }),
    isSessionRevoked: vi.fn().mockResolvedValue(false),
    getTokenVersion: vi.fn().mockResolvedValue(1),
  };
  const rolePermissionCache = {
    getPermissions: vi
      .fn()
      .mockResolvedValue(new Set<string>([Permission.SUPPORT_READ])),
  };

  const gateway = new AppWebSocketGateway(
    jwtService as never,
    tokenStore as never,
    rolePermissionCache as never,
  );

  const emitRoom = vi.fn();
  const disconnectSockets = vi.fn();
  gateway.server = {
    to: vi.fn(() => ({ emit: emitRoom })),
    in: vi.fn(() => ({ disconnectSockets })),
  } as never;

  return {
    gateway,
    jwtService,
    tokenStore,
    rolePermissionCache,
    emitRoom,
    disconnectSockets,
    triggerRevoke: (sids: string[]) => revokeCb?.(sids),
    triggerBump: (userId: string) => bumpCb?.(userId),
  };
}

function createMockSocket(token?: string) {
  return {
    id: 'sock-1',
    handshake: {
      auth: token ? { token } : {},
      headers: {},
    },
    data: {} as Record<string, unknown>,
    join: vi.fn().mockResolvedValue(undefined),
    emit: vi.fn(),
    disconnect: vi.fn(),
    removeAllListeners: vi.fn(),
  };
}

describe('AppWebSocketGateway', () => {
  it('authenticates customer, stores only user+tokenExp (no raw token), and joins user/session rooms', async () => {
    const { gateway, jwtService, rolePermissionCache } = createGatewayFixture();
    const exp = Math.floor(Date.now() / 1000) + 300;
    jwtService.verifyAsync.mockResolvedValue({
      sub: 'usr_1',
      role: UserRole.CUSTOMER,
      ver: 1,
      sid: 'sid_1',
      exp,
    });

    const socket = createMockSocket('jwt-secret-token');
    await gateway.handleConnection(socket as never);

    expect(socket.data).toEqual({
      user: { id: 'usr_1', role: UserRole.CUSTOMER, ver: 1, sid: 'sid_1' },
      tokenExp: exp,
    });
    expect(socket.data).not.toHaveProperty('token');
    expect(socket.data).not.toHaveProperty('permissions');
    expect(rolePermissionCache.getPermissions).not.toHaveBeenCalled();
    expect(socket.join).toHaveBeenCalledWith([
      WsRoom.user('usr_1'),
      WsRoom.session('sid_1'),
    ]);
    expect(socket.emit).toHaveBeenCalledWith(
      SystemWsEvent.READY,
      expect.objectContaining({
        event: SystemWsEvent.READY,
        data: expect.objectContaining({ userId: 'usr_1' }),
      }),
    );
  });

  it('auto-joins all permission rooms for ADMIN / SUPER_ADMIN', async () => {
    const { gateway, jwtService } = createGatewayFixture();
    jwtService.verifyAsync.mockResolvedValue({
      sub: 'adm_1',
      role: UserRole.ADMIN,
      ver: 1,
      sid: 'sid_adm',
      exp: Math.floor(Date.now() / 1000) + 300,
    });

    const socket = createMockSocket('admin-token');
    await gateway.handleConnection(socket as never);

    const joinedRooms = socket.join.mock.calls[0][0] as string[];
    expect(joinedRooms).toContain(WsRoom.user('adm_1'));
    expect(joinedRooms).toContain(WsRoom.session('sid_adm'));
    expect(joinedRooms).toContain(WsRoom.permission(Permission.SUPPORT_READ));
    expect(joinedRooms).toContain(WsRoom.permission(Permission.ORDERS_READ));
  });

  it('auto-joins cached role permissions for CUSTOMER_SUPPORT staff', async () => {
    const { gateway, jwtService, rolePermissionCache } = createGatewayFixture();
    jwtService.verifyAsync.mockResolvedValue({
      sub: 'staff_1',
      role: UserRole.CUSTOMER_SUPPORT,
      ver: 1,
      sid: 'sid_staff',
      exp: Math.floor(Date.now() / 1000) + 300,
    });

    const socket = createMockSocket('staff-token');
    await gateway.handleConnection(socket as never);

    expect(rolePermissionCache.getPermissions).toHaveBeenCalledWith(
      UserRole.CUSTOMER_SUPPORT,
    );
    expect(socket.join).toHaveBeenCalledWith([
      WsRoom.user('staff_1'),
      WsRoom.session('sid_staff'),
      WsRoom.permission(Permission.SUPPORT_READ),
    ]);
  });

  it('disconnects immediately when heartbeat detects expired token', async () => {
    const { gateway } = createGatewayFixture();
    const socket = createMockSocket();
    socket.data = {
      user: { id: 'usr_1', role: UserRole.CUSTOMER, ver: 1, sid: 'sid_1' },
      tokenExp: Math.floor(Date.now() / 1000) - 10,
    };

    await expect(gateway.handleHeartbeat(socket as never)).rejects.toThrow(
      DomainException,
    );
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });

  it('emits FORCE_LOGOUT and disconnects sockets across instances on revoke & logout-all', () => {
    const { gateway, emitRoom, disconnectSockets, triggerRevoke, triggerBump } =
      createGatewayFixture();

    triggerRevoke(['sid_9']);
    expect(gateway.server.to).toHaveBeenCalledWith(WsRoom.session('sid_9'));
    expect(emitRoom).toHaveBeenCalledWith(
      SystemWsEvent.FORCE_LOGOUT,
      expect.objectContaining({ data: { reason: 'SESSION_REVOKED' } }),
    );
    expect(disconnectSockets).toHaveBeenCalledWith(true);

    triggerBump('usr_9');
    expect(gateway.server.to).toHaveBeenCalledWith(WsRoom.user('usr_9'));
    expect(emitRoom).toHaveBeenCalledWith(
      SystemWsEvent.FORCE_LOGOUT,
      expect.objectContaining({ data: { reason: 'LOGOUT_ALL' } }),
    );
    expect(AuthErrorCodes.TOKEN_EXPIRED.code).toBeDefined();
  });
});
