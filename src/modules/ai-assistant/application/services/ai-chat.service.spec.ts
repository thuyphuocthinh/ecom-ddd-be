import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { AiAssistantErrorCodes } from '@/core/index.js';
import type { ICustomerCommercePort } from '../ports/customer-commerce.port.js';
import type { IMcpUserPermissionPort } from '../ports/mcp-user-permission.port.js';
import {
  CUSTOMER_DELEGATION_SCOPES,
  CUSTOMER_MCP_PROVIDERS,
  CUSTOMER_SYSTEM_INSTRUCTIONS,
  ECOM_RUNTIME_BASE,
  GUEST_MCP_PROVIDERS,
  GUEST_SYSTEM_INSTRUCTIONS,
  OPS_SYSTEM_INSTRUCTIONS,
  OPS_UNIFIED_SYSTEM_INSTRUCTIONS,
} from '../../domain/types/ai-assistant.types.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';
import { AiChatScope } from '../../domain/types/ai-chat-session.types.js';
import { AgentProxyService } from './agent-proxy.service.js';
import { AiChatSessionService } from './ai-chat-session.service.js';
import { AiChatService } from './ai-chat.service.js';
import { AiSessionOwnershipService } from './ai-session-ownership.service.js';
import { DelegationTokenService } from './delegation-token.service.js';

describe('AiChatService', () => {
  let delegationTokenService: { mintToken: ReturnType<typeof vi.fn> };
  let agentProxy: {
    streamChat: ReturnType<typeof vi.fn>;
    streamApprove: ReturnType<typeof vi.fn>;
    reconnectStream: ReturnType<typeof vi.fn>;
    getHistory: ReturnType<typeof vi.fn>;
    stopTurn: ReturnType<typeof vi.fn>;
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
  let customerCommercePort: { getCart: ReturnType<typeof vi.fn> };
  let configService: { get: ReturnType<typeof vi.fn> };
  let chatSessionService: { recordTurn: ReturnType<typeof vi.fn> };
  let service: AiChatService;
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
      stopTurn: vi.fn().mockResolvedValue({
        stopped: true,
        sessionId: 'sess-1',
        messageId: 'msg-1',
      }),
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
    customerCommercePort = {
      getCart: vi.fn().mockRejectedValue(new Error('cart unavailable')),
    };
    configService = {
      get: vi.fn().mockReturnValue(undefined),
    };
    chatSessionService = {
      recordTurn: vi.fn().mockResolvedValue(undefined),
    };
    service = new AiChatService(
      delegationTokenService as unknown as DelegationTokenService,
      agentProxy as unknown as AgentProxyService,
      sessionOwnership as unknown as AiSessionOwnershipService,
      userPermissionPort as unknown as IMcpUserPermissionPort,
      customerCommercePort as unknown as ICustomerCommercePort,
      configService as unknown as ConfigService,
      chatSessionService as unknown as AiChatSessionService,
    );
    res = {} as Response;
  });

  describe('guest chat, stop & reconnect', () => {
    it('streams guest chat with single sessionType, guest providers, isolated guest owner key, and storefront runtimeContext', async () => {
      const dto = { prompt: 'Có áo khoác nào không?' };
      await service.streamGuestChat(dto, res, 'guest:client-abc');

      expect(delegationTokenService.mintToken).not.toHaveBeenCalled();
      expect(agentProxy.streamChat).toHaveBeenCalledWith(
        {
          ...dto,
          sessionType: 'single',
          allowedProviders: GUEST_MCP_PROVIDERS,
          runtimeContext: {
            timezone: ECOM_RUNTIME_BASE.timezone,
            locale: ECOM_RUNTIME_BASE.locale,
            systemInstructions: GUEST_SYSTEM_INSTRUCTIONS,
            attributes: {
              currency: ECOM_RUNTIME_BASE.currency,
              channel: 'storefront-guest',
            },
          },
        },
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
        'guest:client-abc',
      );
    });

    it('asserts isolated guest ownership before stopTurn and reconnectGuestStream', async () => {
      const dto = { sessionId: 'guest-sess', messageId: 'msg-1' };
      const result = await service.stopGuestTurn(dto, 'guest:client-abc');

      expect(sessionOwnership.assertOwner).toHaveBeenCalledWith(
        'guest-sess',
        'guest:client-abc',
      );
      expect(agentProxy.stopTurn).toHaveBeenCalledWith(dto);
      expect(result.stopped).toBe(true);

      await service.reconnectGuestStream(
        { sessionId: 'guest-sess', messageId: 'msg-1' },
        res,
        'guest:client-abc',
      );
      expect(agentProxy.reconnectStream).toHaveBeenCalledWith(
        { sessionId: 'guest-sess', messageId: 'msg-1' },
        undefined,
        res,
      );
    });
  });

  describe('customer chat, approve, stop, reconnect, history', () => {
    it('claims sessionId, mints customer token, and injects customer runtimeContext', async () => {
      const dto = { prompt: 'Kiểm tra giỏ hàng', sessionId: 'sess-c1' };
      await service.streamCustomerChat('user-123', dto, res);

      expect(sessionOwnership.claimIfUnownedOrVerify).toHaveBeenCalledWith(
        'sess-c1',
        'user-123',
        AiChatScope.CUSTOMER,
      );
      expect(delegationTokenService.mintToken).toHaveBeenCalledWith(
        'user-123',
        CUSTOMER_DELEGATION_SCOPES,
      );
      expect(agentProxy.streamChat).toHaveBeenCalledWith(
        expect.objectContaining({
          prompt: 'Kiểm tra giỏ hàng',
          sessionId: 'sess-c1',
          sessionType: 'single',
          allowedProviders: CUSTOMER_MCP_PROVIDERS,
          runtimeContext: {
            timezone: ECOM_RUNTIME_BASE.timezone,
            locale: ECOM_RUNTIME_BASE.locale,
            systemInstructions: CUSTOMER_SYSTEM_INSTRUCTIONS,
            attributes: {
              currency: ECOM_RUNTIME_BASE.currency,
              channel: 'storefront-customer',
            },
          },
        }),
        'minted-jwt',
        res,
        expect.any(Function),
      );
    });

    it('asserts ownership and mints token for approveCustomerAction and stopCustomerTurn', async () => {
      const approveDto = {
        sessionId: 'sess-1',
        messageId: 'msg-1',
        action: 'approve' as const,
      };
      await service.approveCustomerAction('user-123', approveDto, res);

      expect(sessionOwnership.assertOwner).toHaveBeenCalledWith(
        'sess-1',
        'user-123',
        AiChatScope.CUSTOMER,
      );
      expect(agentProxy.streamApprove).toHaveBeenCalledWith(
        approveDto,
        'minted-jwt',
        res,
      );

      const stopDto = { sessionId: 'sess-1', messageId: 'msg-2' };
      await service.stopCustomerTurn('user-123', stopDto);
      expect(agentProxy.stopTurn).toHaveBeenCalledWith(stopDto, 'minted-jwt');
    });

    it('blocks IDOR and skips mint/upstream on reconnectCustomerStream & getCustomerHistory', async () => {
      sessionOwnership.assertOwner.mockRejectedValue(
        new AiAssistantDomainException(AiAssistantErrorCodes.SESSION_FORBIDDEN),
      );

      await expect(
        service.reconnectCustomerStream(
          'user-123',
          { sessionId: 'victim', messageId: 'm1' },
          res,
        ),
      ).rejects.toMatchObject({
        code: AiAssistantErrorCodes.SESSION_FORBIDDEN.code,
      });
      expect(delegationTokenService.mintToken).not.toHaveBeenCalled();

      sessionOwnership.assertOwner.mockResolvedValue(undefined);
      await service.getCustomerHistory('user-123', {
        sessionId: 'sess-1',
        limit: 20,
      });
      expect(agentProxy.getHistory).toHaveBeenCalledWith(
        { sessionId: 'sess-1', limit: '20' },
        'minted-jwt',
      );
    });
  });

  describe('ops chat, approve, stop', () => {
    it('mints domain scope and injects domain runtimeContext for orders, inventory, analytics', async () => {
      const dto = { prompt: 'Thống kê hôm nay', sessionId: 'ops-sess' };

      await service.streamOpsChat('ops-orders', 'staff-1', dto, res);
      expect(delegationTokenService.mintToken).toHaveBeenLastCalledWith(
        'staff-1',
        ['ops:orders:read'],
      );
      expect(agentProxy.streamChat).toHaveBeenLastCalledWith(
        expect.objectContaining({
          sessionType: 'single',
          allowedProviders: ['ecom_ops_orders'],
          runtimeContext: expect.objectContaining({
            systemInstructions: OPS_SYSTEM_INSTRUCTIONS['ops-orders'],
            attributes: { currency: 'VND', channel: 'ops-orders' },
          }),
        }),
        'minted-jwt',
        res,
        expect.any(Function),
      );

      await service.streamOpsChat('ops-inventory', 'staff-1', dto, res);
      expect(delegationTokenService.mintToken).toHaveBeenLastCalledWith(
        'staff-1',
        ['ops:inventory:read'],
      );

      await service.streamOpsChat('ops-analytics', 'staff-1', dto, res);
      expect(delegationTokenService.mintToken).toHaveBeenLastCalledWith(
        'staff-1',
        ['ops:analytics:read'],
      );
    });

    it('rejects users without ops scopes with AI-006 on approveOpsAction and stopOpsTurn', async () => {
      userPermissionPort.getGrantedOpsScopes.mockResolvedValue([]);

      await expect(
        service.stopOpsTurn('user-123', { sessionId: 's1', messageId: 'm1' }),
      ).rejects.toMatchObject({
        code: AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE.code,
      });
      expect(sessionOwnership.assertOwner).not.toHaveBeenCalled();
      expect(delegationTokenService.mintToken).not.toHaveBeenCalled();
    });

    it('asserts ownership and mints granted ops scopes on approveOpsAction and stopOpsTurn', async () => {
      userPermissionPort.getGrantedOpsScopes.mockResolvedValue([
        'ops:orders:read',
        'ops:analytics:read',
      ]);

      await service.approveOpsAction(
        'staff-1',
        { sessionId: 'ops-1', messageId: 'm1', action: 'approve' },
        res,
      );
      expect(agentProxy.streamApprove).toHaveBeenCalledWith(
        { sessionId: 'ops-1', messageId: 'm1', action: 'approve' },
        'minted-jwt',
        res,
      );

      await service.stopOpsTurn('staff-1', {
        sessionId: 'ops-1',
        messageId: 'm2',
      });
      expect(agentProxy.stopTurn).toHaveBeenCalledWith(
        { sessionId: 'ops-1', messageId: 'm2' },
        'minted-jwt',
      );

      await service.reconnectOpsStream(
        'staff-1',
        { sessionId: 'ops-1', messageId: 'm2' },
        res,
      );
      expect(delegationTokenService.mintToken).toHaveBeenLastCalledWith(
        'staff-1',
        ['ops:orders:read', 'ops:analytics:read'],
      );
      expect(agentProxy.reconnectStream).toHaveBeenCalledWith(
        { sessionId: 'ops-1', messageId: 'm2' },
        'minted-jwt',
        res,
      );

      await service.getOpsHistory('staff-1', {
        sessionId: 'ops-1',
        limit: 15,
      });
      expect(agentProxy.getHistory).toHaveBeenCalledWith(
        { sessionId: 'ops-1', limit: '15' },
        'minted-jwt',
      );
    });

    it('streams unified cross-domain ops chat with granted providers, critic reflection, and configured model', async () => {
      configService.get.mockReturnValue('claude-sonnet-4-5');
      userPermissionPort.getGrantedOpsScopes.mockResolvedValue([
        'ops:orders:read',
        'ops:inventory:read',
      ]);

      await service.streamAllOpsChat(
        'staff-1',
        { prompt: 'Đơn chờ nào sắp thiếu tồn kho?' },
        res,
      );

      expect(delegationTokenService.mintToken).toHaveBeenCalledWith('staff-1', [
        'ops:orders:read',
        'ops:inventory:read',
      ]);
      expect(agentProxy.streamChat).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionType: 'single',
          allowedProviders: ['ecom_ops_orders', 'ecom_ops_inventory'],
          enableCriticReflection: true,
          model: 'claude-sonnet-4-5',
          runtimeContext: expect.objectContaining({
            systemInstructions: OPS_UNIFIED_SYSTEM_INSTRUCTIONS,
            attributes: {
              currency: 'VND',
              channel: 'ops-all',
              grantedDomains: 'ecom_ops_orders,ecom_ops_inventory',
            },
          }),
        }),
        'minted-jwt',
        res,
        expect.any(Function),
      );
    });

    it('rejects streamAllOpsChat with AI-006 when staff holds zero ops scopes', async () => {
      userPermissionPort.getGrantedOpsScopes.mockResolvedValue([]);

      await expect(
        service.streamAllOpsChat('staff-1', { prompt: 'hello' }, res),
      ).rejects.toMatchObject({
        code: AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE.code,
      });
    });

    it('injects cartItemCount into customer runtimeContext when cart lookup succeeds and sets critic on ops-analytics', async () => {
      customerCommercePort.getCart.mockResolvedValueOnce({ quantityCount: 3 });
      await service.streamCustomerChat('user-1', { prompt: 'Gợi ý thêm' }, res);

      expect(agentProxy.streamChat).toHaveBeenLastCalledWith(
        expect.objectContaining({
          runtimeContext: expect.objectContaining({
            attributes: {
              currency: 'VND',
              channel: 'storefront-customer',
              cartItemCount: 3,
            },
          }),
        }),
        'minted-jwt',
        res,
        expect.any(Function),
      );

      configService.get.mockReturnValue('claude-sonnet-4-5');
      await service.streamOpsChat(
        'ops-analytics',
        'staff-1',
        { prompt: 'Tổng kết tháng' },
        res,
      );
      expect(agentProxy.streamChat).toHaveBeenLastCalledWith(
        expect.objectContaining({
          enableCriticReflection: true,
          model: 'claude-sonnet-4-5',
        }),
        'minted-jwt',
        res,
        expect.any(Function),
      );
    });

    it('includes ops:orders:write scope on streamOpsChat(ops-orders) when staff holds ORDERS_CANCEL', async () => {
      userPermissionPort.hasAllPermissions.mockResolvedValueOnce(true);

      await service.streamOpsChat(
        'ops-orders',
        'staff-cancel',
        { prompt: 'Hủy đơn #ORD-1' },
        res,
      );

      expect(delegationTokenService.mintToken).toHaveBeenLastCalledWith(
        'staff-cancel',
        ['ops:orders:read', 'ops:orders:write'],
      );
    });
  });
});
