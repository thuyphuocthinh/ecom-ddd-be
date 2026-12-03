import { describe, expect, it, vi } from 'vitest';
import { Permission } from '../../domain/types/permissions.js';
import { SystemWsEvent, WsRoom } from './websocket.events.js';
import { WebSocketDispatcherService } from './websocket-dispatcher.service.js';

describe('WebSocketDispatcherService', () => {
  it('wraps payloads in WsEventEnvelope with ClsService traceId and supports multi-room emit', () => {
    const emit = vi.fn();
    const except = vi.fn(() => ({ emit }));
    const to = vi.fn(() => ({ emit, except }));
    const gateway = { server: { to } };
    const cls = { getId: vi.fn(() => 'cls-trace-42') };

    const dispatcher = new WebSocketDispatcherService(
      gateway as never,
      cls as never,
    );

    dispatcher.emitToRooms(
      [WsRoom.user('usr_1'), WsRoom.permission(Permission.SUPPORT_READ)],
      SystemWsEvent.READY,
      { userId: 'usr_1', connectedAt: '2026-12-02T00:00:00.000Z' },
    );

    expect(to).toHaveBeenCalledWith(['user_usr_1', 'perm_support:read']);
    expect(emit).toHaveBeenCalledWith(
      SystemWsEvent.READY,
      expect.objectContaining({
        event: SystemWsEvent.READY,
        data: { userId: 'usr_1', connectedAt: '2026-12-02T00:00:00.000Z' },
        traceId: 'cls-trace-42',
        timestamp: expect.any(String),
      }),
    );
  });

  it('supports excludeRooms option via socket.io except()', () => {
    const emit = vi.fn();
    const except = vi.fn(() => ({ emit }));
    const to = vi.fn(() => ({ emit, except }));
    const dispatcher = new WebSocketDispatcherService(
      { server: { to } } as never,
      { getId: () => 'trace-99' } as never,
    );

    dispatcher.emitToRooms(
      [WsRoom.permission(Permission.SUPPORT_READ)],
      SystemWsEvent.FORCE_LOGOUT,
      { reason: 'SESSION_REVOKED' },
      { excludeRooms: [WsRoom.user('staff_1')] },
    );

    expect(except).toHaveBeenCalledWith(['user_staff_1']);
    expect(emit).toHaveBeenCalledTimes(1);
  });
});
