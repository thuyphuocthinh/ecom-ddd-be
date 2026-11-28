import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Response } from 'express';
import { AiAssistantErrorCodes, type ICurrentUser } from '@/core/index.js';
import type { IMcpUserPermissionPort } from '../../application/ports/mcp-user-permission.port.js';
import { AgentProxyService } from '../../application/services/agent-proxy.service.js';
import { AiSessionOwnershipService } from '../../application/services/ai-session-ownership.service.js';
import { DelegationTokenService } from '../../application/services/delegation-token.service.js';
import {
  CUSTOMER_DELEGATION_SCOPES,
  CUSTOMER_MCP_PROVIDERS,
  GUEST_MCP_PROVIDERS,
} from '../../domain/types/ai-assistant.types.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';
import { AiChatController } from './ai-chat.controller.js';

const USER: ICurrentUser = {
  id: 'user-123',
  email: 'user@example.com',
  role: 'CUSTOMER',
};

const ADMIN_USER: ICurrentUser = {
  id: 'staff-1',
  email: 'staff@example.com',
  role: 'STAFF',
};

describe('AiChatController', () => {
  let delegationTokenService: { mintToken: ReturnType<typeof vi.fn> };
  let agentProxy: {
    streamChat: ReturnType<typeof vi.fn>;
    streamApprove: ReturnType<typeof vi.fn>;
    reconnectStream: ReturnType<typeof vi.fn>;
    getHistory: ReturnType<typeof vi.fn>;
  };
  let sessionOwnership: {
    assertOwner: ReturnType<typeof vi.fn>;
    claimIfUnownedOrVerify: ReturnType<typeof vi.fn>;
    bindSessionOwner: ReturnType<typeof vi.fn>;
  };
  let userPermissionPort: {
    hasAllPermissions: ReturnType<typeof vi.fn>;
    getGrantedOpsScopes: ReturnType<typeof vi.fn>;
  };
  let controller: AiChatController;
  let res: Response;

  beforeEach(() => {
    delegationTokenService = {
      mintToken: vi.fn().mockResolvedValue('minted-jwt'),
    };
    agentProxy = {
      streamChat: vi.fn().mockResolvedValue(undefined),
      streamApprove: vi.fn().mockResolvedValue(undefined),
      reconnectStream: vi.fn().mockResolvedValue(undefined),
      getHistory: vi.fn().mockResolvedValue({ messages: [] }),
    };
    sessionOwnership = {
      assertOwner: vi.fn().mockResolvedValue(undefined),
      claimIfUnownedOrVerify: vi.fn().mockResolvedValue(undefined),
      bindSessionOwner: vi.fn().mockResolvedValue(undefined),
    };
    userPermissionPort = {
      hasAllPermissions: vi.fn(),
      getGrantedOpsScopes: vi.fn(),
    };
    controller = new AiChatController(
      delegationTokenService as unknown as DelegationTokenService,
      agentProxy as unknown as AgentProxyService,
      sessionOwnership as unknown as AiSessionOwnershipService,
      userPermissionPort as unknown as IMcpUserPermissionPort,
    );
    res = {} as Response;
  });

  describe('guestChat', () => {
    it('streams without minting a token and binds returned sessionId to guest', async () => {
      const dto = { prompt: 'Có áo khoác nào không?' };
      await controller.guestChat(dto, res);

      expect(delegationTokenService.mintToken).not.toHaveBeenCalled();
      expect(sessionOwnership.claimIfUnownedOrVerify).not.toHaveBeenCalled();
      expect(agentProxy.streamChat).toHaveBeenCalledWith(
        { ...dto, allowedProviders: GUEST_MCP_PROVIDERS },
        undefined,
        res,
        expect.any(Function),
      );

      const onSessionId = agentProxy.streamChat.mock.calls[0]?.[3] as (
        sid: string,
      ) => Promise<void>;
      await onSessionId('guest-sess-1');
      expect(sessionOwnership.bindSessionOwner).toHaveBeenCalledWith(
        'guest-sess-1',
        'guest',
      );
    });

    it('verifies guest ownership when resuming an existing sessionId', async () => {
      const dto = { prompt: 'Tiếp tục', sessionId: 'sess-existing' };
      await controller.guestChat(dto, res);

      expect(sessionOwnership.claimIfUnownedOrVerify).toHaveBeenCalledWith(
        'sess-existing',
        'guest',
      );
    });
  });

  describe('customerChat', () => {
    it('claims sessionId, mints customer delegation token, streams, and binds session owner', async () => {
      const dto = { prompt: 'Kiểm tra giỏ hàng', sessionId: 'sess-c1' };
      await controller.customerChat(USER, dto, res);

      expect(sessionOwnership.claimIfUnownedOrVerify).toHaveBeenCalledWith(
        'sess-c1',
        'user-123',
      );
      expect(delegationTokenService.mintToken).toHaveBeenCalledWith(
        'user-123',
        CUSTOMER_DELEGATION_SCOPES,
      );
      expect(agentProxy.streamChat).toHaveBeenCalledWith(
        { ...dto, allowedProviders: CUSTOMER_MCP_PROVIDERS },
        'minted-jwt',
        res,
        expect.any(Function),
      );

      const onSessionId = agentProxy.streamChat.mock.calls[0]?.[3] as (
        sid: string,
      ) => Promise<void>;
      await onSessionId('sess-new');
      expect(sessionOwnership.bindSessionOwner).toHaveBeenCalledWith(
        'sess-new',
        'user-123',
      );
    });
  });

  describe('customerApprove / reconnectStream / getHistory', () => {
    it('asserts ownership and mints fresh token for customerApprove', async () => {
      const dto = {
        sessionId: 'sess-1',
        messageId: 'msg-1',
        action: 'approve' as const,
      };
      await controller.customerApprove(USER, dto, res);

      expect(sessionOwnership.assertOwner).toHaveBeenCalledWith(
        'sess-1',
        'user-123',
      );
      expect(delegationTokenService.mintToken).toHaveBeenCalledWith(
        'user-123',
        CUSTOMER_DELEGATION_SCOPES,
      );
      expect(agentProxy.streamApprove).toHaveBeenCalledWith(
        dto,
        'minted-jwt',
        res,
      );
    });

    it('blocks IDOR and skips mint/upstream when ownership check fails', async () => {
      sessionOwnership.assertOwner.mockRejectedValue(
        new AiAssistantDomainException(AiAssistantErrorCodes.SESSION_FORBIDDEN),
      );

      await expect(
        controller.reconnectStream(
          USER,
          { sessionId: 'victim-sess', messageId: 'm1' },
          res,
        ),
      ).rejects.toMatchObject({
        code: AiAssistantErrorCodes.SESSION_FORBIDDEN.code,
      });
      expect(delegationTokenService.mintToken).not.toHaveBeenCalled();
      expect(agentProxy.reconnectStream).not.toHaveBeenCalled();
    });

    it('forwards reconnectStream with ownership check and customer delegation token', async () => {
      await controller.reconnectStream(
        USER,
        { sessionId: 'sess-1', messageId: 'msg-2' },
        res,
      );

      expect(sessionOwnership.assertOwner).toHaveBeenCalledWith(
        'sess-1',
        'user-123',
      );
      expect(agentProxy.reconnectStream).toHaveBeenCalledWith(
        { sessionId: 'sess-1', messageId: 'msg-2' },
        'minted-jwt',
        res,
      );
    });

    it('forwards getHistory with optional numeric limit stringified', async () => {
      const result = await controller.getHistory(USER, {
        sessionId: 'sess-1',
        limit: 20,
      });

      expect(result).toEqual({ messages: [] });
      expect(sessionOwnership.assertOwner).toHaveBeenCalledWith(
        'sess-1',
        'user-123',
      );
      expect(agentProxy.getHistory).toHaveBeenCalledWith(
        { sessionId: 'sess-1', limit: '20' },
        'minted-jwt',
      );
    });
  });

  describe('Ops chat and approve endpoints', () => {
    it('mints domain-specific single scope for orders, inventory, and analytics chats', async () => {
      const dto = { prompt: 'Thống kê hôm nay', sessionId: 'ops-sess' };

      await controller.opsOrdersChat(ADMIN_USER, dto, res);
      expect(delegationTokenService.mintToken).toHaveBeenLastCalledWith(
        'staff-1',
        ['ops:orders:read'],
      );
      expect(agentProxy.streamChat).toHaveBeenLastCalledWith(
        { ...dto, allowedProviders: ['ecom_ops_orders'] },
        'minted-jwt',
        res,
        expect.any(Function),
      );

      await controller.opsInventoryChat(ADMIN_USER, dto, res);
      expect(delegationTokenService.mintToken).toHaveBeenLastCalledWith(
        'staff-1',
        ['ops:inventory:read'],
      );
      expect(agentProxy.streamChat).toHaveBeenLastCalledWith(
        { ...dto, allowedProviders: ['ecom_ops_inventory'] },
        'minted-jwt',
        res,
        expect.any(Function),
      );

      await controller.opsAnalyticsChat(ADMIN_USER, dto, res);
      expect(delegationTokenService.mintToken).toHaveBeenLastCalledWith(
        'staff-1',
        ['ops:analytics:read'],
      );
      expect(agentProxy.streamChat).toHaveBeenLastCalledWith(
        { ...dto, allowedProviders: ['ecom_ops_analytics'] },
        'minted-jwt',
        res,
        expect.any(Function),
      );

      expect(sessionOwnership.claimIfUnownedOrVerify).toHaveBeenCalledTimes(3);
    });

    it('blocks customer (zero ops scopes) on admin/ai/approve with AI-006', async () => {
      userPermissionPort.getGrantedOpsScopes.mockResolvedValue([]);

      await expect(
        controller.opsApprove(
          USER,
          { sessionId: 'sess-1', messageId: 'm1', action: 'approve' },
          res,
        ),
      ).rejects.toMatchObject({
        code: AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE.code,
      });
      expect(sessionOwnership.assertOwner).not.toHaveBeenCalled();
      expect(delegationTokenService.mintToken).not.toHaveBeenCalled();
    });

    it('asserts ownership and mints live granted ops scopes on admin/ai/approve', async () => {
      userPermissionPort.getGrantedOpsScopes.mockResolvedValue([
        'ops:orders:read',
        'ops:analytics:read',
      ]);
      const dto = {
        sessionId: 'ops-sess-1',
        messageId: 'm-ops',
        action: 'reject' as const,
      };

      await controller.opsApprove(ADMIN_USER, dto, res);

      expect(sessionOwnership.assertOwner).toHaveBeenCalledWith(
        'ops-sess-1',
        'staff-1',
      );
      expect(delegationTokenService.mintToken).toHaveBeenCalledWith('staff-1', [
        'ops:orders:read',
        'ops:analytics:read',
      ]);
      expect(agentProxy.streamApprove).toHaveBeenCalledWith(
        dto,
        'minted-jwt',
        res,
      );
    });
  });
});
