import { describe, expect, it, vi } from 'vitest';
import {
  DomainException,
  NotificationErrorCodes,
  type IWebSocketDispatcher,
} from '@/core/index.js';
import {
  NotificationCategory,
  NotificationScope,
  type INotificationRepository,
} from '../../domain/index.js';
import { NotificationWsEvent } from '../../presentation/realtime/notification-ws.events.js';
import { NotificationQueryService } from './notification-query.service.js';

describe('NotificationQueryService', () => {
  function buildService() {
    const repo = {
      insertManyReturningInserted: vi.fn(),
      listByUserKeyset: vi.fn(),
      countUnread: vi.fn(async () => 4),
      markRead: vi.fn(),
      markAllRead: vi.fn(),
    } satisfies INotificationRepository;

    const ws = {
      emitToRoom: vi.fn(),
      emitToRooms: vi.fn(),
      emitToUser: vi.fn(),
      emitToUsers: vi.fn(),
      emitToPermission: vi.fn(),
    } satisfies IWebSocketDispatcher;

    return {
      repo,
      ws,
      service: new NotificationQueryService(repo, ws),
    };
  }

  it('throws NTF-001 when markRead target does not exist or belongs to another user/scope', async () => {
    const { service, repo, ws } = buildService();
    repo.markRead.mockResolvedValue({
      found: false,
      id: 'ntf_missing',
      readAt: null,
      unreadCount: 4,
    });

    await expect(
      service.markRead({
        id: 'ntf_missing',
        userId: 'u-1',
        scope: NotificationScope.CUSTOMER,
      }),
    ).rejects.toMatchObject({
      code: NotificationErrorCodes.NOTIFICATION_NOT_FOUND.code,
    });
    expect(ws.emitToUser).not.toHaveBeenCalled();
  });

  it('emits notification:read to user room for multi-tab sync on markRead', async () => {
    const { service, repo, ws } = buildService();
    const readAt = new Date('2026-12-03T11:00:00.000Z');
    repo.markRead.mockResolvedValue({
      found: true,
      id: 'ntf_1',
      readAt,
      unreadCount: 3,
    });

    const result = await service.markRead({
      id: 'ntf_1',
      userId: 'u-1',
      scope: NotificationScope.CUSTOMER,
    });

    expect(result).toEqual({
      id: 'ntf_1',
      readAt: readAt.toISOString(),
      unreadCount: 3,
    });
    expect(ws.emitToUser).toHaveBeenCalledWith(
      'u-1',
      NotificationWsEvent.READ,
      {
        scope: NotificationScope.CUSTOMER,
        notificationId: 'ntf_1',
        readAt: readAt.toISOString(),
        unreadCount: 3,
      },
    );
  });

  it('emits notification:read_all only when updatedCount > 0', async () => {
    const { service, repo, ws } = buildService();
    const readAt = new Date('2026-12-03T11:05:00.000Z');

    repo.markAllRead.mockResolvedValueOnce({
      updatedCount: 0,
      readAt,
      unreadCount: 0,
    });
    await service.markAllRead({
      userId: 'u-1',
      scope: NotificationScope.ADMIN,
    });
    expect(ws.emitToUser).not.toHaveBeenCalled();

    repo.markAllRead.mockResolvedValueOnce({
      updatedCount: 5,
      readAt,
      unreadCount: 0,
    });
    const res = await service.markAllRead({
      userId: 'u-1',
      scope: NotificationScope.ADMIN,
      category: NotificationCategory.ORDER,
    });
    expect(res.updatedCount).toBe(5);
    expect(ws.emitToUser).toHaveBeenCalledWith(
      'u-1',
      NotificationWsEvent.READ_ALL,
      {
        scope: NotificationScope.ADMIN,
        category: NotificationCategory.ORDER,
        readAt: readAt.toISOString(),
        unreadCount: 0,
      },
    );
  });

  it('is an instance of DomainException when missing', async () => {
    const { service, repo } = buildService();
    repo.markRead.mockResolvedValue({
      found: false,
      id: 'ntf_x',
      readAt: null,
      unreadCount: 0,
    });

    await expect(
      service.markRead({
        id: 'ntf_x',
        userId: 'u-1',
        scope: NotificationScope.CUSTOMER,
      }),
    ).rejects.toBeInstanceOf(DomainException);
  });
});
