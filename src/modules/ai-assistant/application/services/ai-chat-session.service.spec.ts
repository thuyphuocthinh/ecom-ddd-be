import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiAssistantErrorCodes } from '@/core/index.js';
import {
  AiChatScope,
  buildAiMessagePreview,
  buildAiSessionTitle,
  type IAiChatSessionRepository,
} from '../../domain/types/ai-chat-session.types.js';
import type { IMcpUserPermissionPort } from '../ports/mcp-user-permission.port.js';
import { AiChatSessionService } from './ai-chat-session.service.js';

describe('AiChatSessionService', () => {
  let repo: {
    upsertTurn: ReturnType<typeof vi.fn>;
    findOwnerById: ReturnType<typeof vi.fn>;
    listByUser: ReturnType<typeof vi.fn>;
    renameByUser: ReturnType<typeof vi.fn>;
    archiveByUser: ReturnType<typeof vi.fn>;
  };
  let permissionPort: {
    hasAllPermissions: ReturnType<typeof vi.fn>;
    getGrantedOpsScopes: ReturnType<typeof vi.fn>;
  };
  let service: AiChatSessionService;

  beforeEach(() => {
    repo = {
      upsertTurn: vi.fn().mockResolvedValue(undefined),
      findOwnerById: vi.fn().mockResolvedValue(null),
      listByUser: vi.fn().mockResolvedValue({
        data: [],
        meta: {
          page: 1,
          limit: 20,
          total: 0,
          totalPages: 1,
          hasMore: false,
          totalCapped: false,
        },
      }),
      renameByUser: vi.fn().mockResolvedValue({
        id: 'sess-1',
        scope: AiChatScope.CUSTOMER,
        domain: null,
        title: 'Tiêu đề mới',
        lastMessagePreview: null,
        messageCount: 2,
        lastActiveAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      }),
      archiveByUser: vi.fn().mockResolvedValue(true),
    };
    permissionPort = {
      hasAllPermissions: vi.fn().mockResolvedValue(true),
      getGrantedOpsScopes: vi.fn().mockResolvedValue(['ops:orders:read']),
    };
    service = new AiChatSessionService(
      repo as unknown as IAiChatSessionRepository,
      permissionPort as unknown as IMcpUserPermissionPort,
    );
  });

  describe('title & preview helpers', () => {
    it('normalizes whitespace and truncates long prompts cleanly', () => {
      expect(buildAiSessionTitle('   \n  ')).toBe('Cuộc trò chuyện mới');
      expect(buildAiSessionTitle('  Tìm   áo khoác\nnam size L  ')).toBe(
        'Tìm áo khoác nam size L',
      );
      const longPrompt = 'a'.repeat(120);
      expect(buildAiSessionTitle(longPrompt).length).toBeLessThanOrEqual(80);
      expect(buildAiSessionTitle(longPrompt).endsWith('…')).toBe(true);
      expect(buildAiMessagePreview('   ')).toBeNull();
    });
  });

  describe('recordTurn', () => {
    it('upserts session metadata with normalized title and preview', async () => {
      await service.recordTurn({
        sessionId: 'sess-1',
        userId: 'user-1',
        scope: AiChatScope.CUSTOMER,
        prompt: '  Gợi ý giày chạy bộ dưới 1 triệu  ',
      });

      expect(repo.upsertTurn).toHaveBeenCalledWith({
        sessionId: 'sess-1',
        userId: 'user-1',
        scope: AiChatScope.CUSTOMER,
        prompt: '  Gợi ý giày chạy bộ dưới 1 triệu  ',
        title: 'Gợi ý giày chạy bộ dưới 1 triệu',
        lastMessagePreview: 'Gợi ý giày chạy bộ dưới 1 triệu',
      });
    });

    it('swallows DB errors so active SSE streams are not interrupted', async () => {
      repo.upsertTurn.mockRejectedValue(new Error('DB transient error'));

      await expect(
        service.recordTurn({
          sessionId: 'sess-1',
          userId: 'user-1',
          scope: AiChatScope.CUSTOMER,
          prompt: 'Hello',
        }),
      ).resolves.toBeUndefined();
    });
  });

  describe('customer sessions', () => {
    it('lists only CUSTOMER sessions for the authenticated user and forwards search query q', async () => {
      await service.listCustomerSessions('user-1', {
        q: 'giày',
        page: 2,
        limit: 15,
      });

      expect(repo.listByUser).toHaveBeenCalledWith({
        userId: 'user-1',
        scope: AiChatScope.CUSTOMER,
        q: 'giày',
        page: 2,
        limit: 15,
      });
    });

    it('renames customer session and throws AI-012 when session not found', async () => {
      const updated = await service.renameCustomerSession(
        'user-1',
        'sess-1',
        '  Đơn   giao nhanh  ',
      );
      expect(repo.renameByUser).toHaveBeenCalledWith({
        sessionId: 'sess-1',
        userId: 'user-1',
        scope: AiChatScope.CUSTOMER,
        title: 'Đơn giao nhanh',
      });
      expect(updated.title).toBe('Tiêu đề mới');

      repo.renameByUser.mockResolvedValue(null);
      await expect(
        service.renameCustomerSession('user-1', 'sess-missing', 'Test'),
      ).rejects.toMatchObject({
        code: AiAssistantErrorCodes.SESSION_NOT_FOUND.code,
      });
    });

    it('throws AI-012 SESSION_NOT_FOUND when archiving non-existent or foreign session', async () => {
      repo.archiveByUser.mockResolvedValue(false);

      await expect(
        service.archiveCustomerSession('user-1', 'sess-foreign'),
      ).rejects.toMatchObject({
        code: AiAssistantErrorCodes.SESSION_NOT_FOUND.code,
        status: AiAssistantErrorCodes.SESSION_NOT_FOUND.status,
      });
    });
  });

  describe('admin ops sessions', () => {
    it('rejects users with no granted ops scopes with AI-006', async () => {
      permissionPort.getGrantedOpsScopes.mockResolvedValue([]);

      await expect(
        service.listOpsSessions('cust-1', { page: 1 }),
      ).rejects.toMatchObject({
        code: AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE.code,
      });
      expect(repo.listByUser).not.toHaveBeenCalled();
    });

    it('lists and archives ADMIN sessions scoped to the current staff member', async () => {
      await service.listOpsSessions('staff-1', {
        domain: 'ops-orders',
        page: 1,
        limit: 10,
      });
      expect(repo.listByUser).toHaveBeenCalledWith({
        userId: 'staff-1',
        scope: AiChatScope.ADMIN,
        domain: 'ops-orders',
        page: 1,
        limit: 10,
      });

      await service.archiveOpsSession('staff-1', 'sess-admin-1');
      expect(repo.archiveByUser).toHaveBeenCalledWith({
        sessionId: 'sess-admin-1',
        userId: 'staff-1',
        scope: AiChatScope.ADMIN,
      });
    });
  });
});
