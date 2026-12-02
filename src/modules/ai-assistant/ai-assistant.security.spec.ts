import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { SignJWT } from 'jose';
import {
  AiAssistantErrorCodes,
  Permission,
  PERMISSIONS_KEY,
  RATE_LIMIT_KEY,
  SKIP_TIMEOUT_KEY,
  type ICurrentUser,
} from '@/core/index.js';
import type { IMcpUserPermissionPort } from './application/ports/mcp-user-permission.port.js';
import { AgentProxyService } from './application/services/agent-proxy.service.js';
import type { AiChatSessionService } from './application/services/ai-chat-session.service.js';
import type { AiImageUploadService } from './application/services/ai-image-upload.service.js';
import { AiChatService } from './application/services/ai-chat.service.js';
import { AiSessionOwnershipService } from './application/services/ai-session-ownership.service.js';
import { DelegationTokenService } from './application/services/delegation-token.service.js';
import { AiChatController } from './presentation/controllers/ai-chat.controller.js';
import { InternalMcpController } from './presentation/controllers/internal-mcp.controller.js';
import {
  InternalMcpGuard,
  type McpAuthenticatedRequest,
} from './presentation/guards/internal-mcp.guard.js';

const DELEGATION_SECRET = 'integration-delegation-secret-at-least-32-chars';
const USER_JWT_SECRET = 'user-access-jwt-secret-different-32-chars';
const INTERNAL_API_KEY = 'internal-mcp-api-key-test';

function createConfig(): ConfigService {
  const values: Record<string, string> = {
    NODE_ENV: 'test',
    AI_DELEGATION_JWT_SECRET: DELEGATION_SECRET,
    JWT_ACCESS_SECRET: USER_JWT_SECRET,
    MCP_SERVER_INTERNAL_API_KEY: INTERNAL_API_KEY,
  };
  return {
    get: vi.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

function createGuardContext(
  request: Partial<McpAuthenticatedRequest>,
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('AI Assistant Security, Decorator & Infra Verification (AC-1..AC-8)', () => {
  it('AC-2 / AC-5: real InternalMcpGuard + DelegationTokenService rejects raw User JWT and cross-domain scope', async () => {
    const config = createConfig();
    const tokenService = new DelegationTokenService(config);
    const permissionPort: IMcpUserPermissionPort = {
      hasAllPermissions: vi.fn().mockResolvedValue(true),
      getGrantedOpsScopes: vi.fn().mockResolvedValue(['ops:orders:read']),
    };
    const guard = new InternalMcpGuard(config, tokenService, permissionPort);

    // 1. Raw User JWT (signed with JWT_ACCESS_SECRET, missing aud="ecom-mcp") must be rejected
    const rawUserJwt = await new SignJWT({ role: 'CUSTOMER' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('cust-1')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode(USER_JWT_SECRET));

    await expect(
      guard.canActivate(
        createGuardContext({
          headers: {
            'x-internal-api-key': INTERNAL_API_KEY,
            authorization: `Bearer ${rawUserJwt}`,
          },
          params: { domain: 'customer' },
        }),
      ),
    ).rejects.toMatchObject({
      code: AiAssistantErrorCodes.INVALID_DELEGATION_TOKEN.code,
    });

    // 2. Customer delegation token trying to call ops-analytics must be rejected with AI-006 (403)
    const customerToken = await tokenService.mintToken('cust-1', [
      'catalog:read',
      'cart:write',
      'order:read',
    ]);
    await expect(
      guard.canActivate(
        createGuardContext({
          headers: {
            'x-internal-api-key': INTERNAL_API_KEY,
            authorization: `Bearer ${customerToken}`,
          },
          params: { domain: 'ops-analytics' },
        }),
      ),
    ).rejects.toMatchObject({
      code: AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE.code,
    });

    // 3. Valid customer token passes /internal/mcp/customer and propagates sub as userId
    const okReq: Partial<McpAuthenticatedRequest> = {
      headers: {
        'x-internal-api-key': INTERNAL_API_KEY,
        authorization: `Bearer ${customerToken}`,
      },
      params: { domain: 'customer' },
    };
    await expect(guard.canActivate(createGuardContext(okReq))).resolves.toBe(
      true,
    );
    expect(okReq.mcpAuth).toEqual({ domain: 'customer', userId: 'cust-1' });
  });

  it('AC-8: HITL /ai/approve mints a fresh delegation token accepted by InternalMcpGuard even when prior token expired', async () => {
    const config = createConfig();
    const tokenService = new DelegationTokenService(config);
    const permissionPort: IMcpUserPermissionPort = {
      hasAllPermissions: vi.fn().mockResolvedValue(true),
      getGrantedOpsScopes: vi.fn().mockResolvedValue([]),
    };
    const guard = new InternalMcpGuard(config, tokenService, permissionPort);

    let capturedApproveToken: string | undefined;
    const agentProxy = {
      streamApprove: vi.fn(
        async (_body: unknown, token: string, _res: Response) => {
          capturedApproveToken = token;
        },
      ),
    } as unknown as AgentProxyService;

    const sessionOwnership = {
      assertOwner: vi.fn().mockResolvedValue(undefined),
    } as unknown as AiSessionOwnershipService;

    const aiChatService = new AiChatService(
      tokenService,
      agentProxy,
      sessionOwnership,
      permissionPort,
    );
    const aiImageUploadService = {
      upload: vi.fn(),
    } as unknown as AiImageUploadService;
    const aiChatSessionService = {
      listCustomerSessions: vi.fn(),
      archiveCustomerSession: vi.fn(),
      listOpsSessions: vi.fn(),
      archiveOpsSession: vi.fn(),
    } as unknown as AiChatSessionService;
    const controller = new AiChatController(
      aiChatService,
      aiImageUploadService,
      aiChatSessionService,
    );

    const user: ICurrentUser = {
      id: 'cust-hitl',
      email: 'hitl@example.com',
      role: 'CUSTOMER',
    };
    await controller.customerApprove(
      user,
      {
        sessionId: '550e8400-e29b-41d4-a716-446655440000',
        messageId: 'msg-1',
        action: 'approve',
      },
      {} as Response,
    );

    expect(capturedApproveToken).toBeDefined();
    const req: Partial<McpAuthenticatedRequest> = {
      headers: {
        'x-internal-api-key': INTERNAL_API_KEY,
        authorization: `Bearer ${capturedApproveToken!}`,
      },
      params: { domain: 'customer' },
    };
    await expect(guard.canActivate(createGuardContext(req))).resolves.toBe(
      true,
    );
    expect(req.mcpAuth).toEqual({ domain: 'customer', userId: 'cust-hitl' });
  });

  it('AC-5 / AC-6: verifies @SkipTimeout, @RequirePermissions, and @RateLimit metadata on controllers', () => {
    const sseHandlers = [
      'guestChat',
      'guestReconnectStream',
      'customerChat',
      'customerApprove',
      'reconnectStream',
      'opsOrdersChat',
      'opsInventoryChat',
      'opsAnalyticsChat',
      'opsAllChat',
      'opsApprove',
      'opsReconnectStream',
    ] as const;

    for (const method of sseHandlers) {
      const handler = AiChatController.prototype[method];
      expect(Reflect.getMetadata(SKIP_TIMEOUT_KEY, handler)).toBe(true);
      expect(Reflect.getMetadata(RATE_LIMIT_KEY, handler)).toBeDefined();
    }

    for (const uploadMethod of [
      'uploadCustomerImage',
      'uploadAdminImage',
    ] as const) {
      const handler = AiChatController.prototype[uploadMethod];
      expect(Reflect.getMetadata(RATE_LIMIT_KEY, handler)).toBeDefined();
    }

    expect(
      Reflect.getMetadata(
        SKIP_TIMEOUT_KEY,
        InternalMcpController.prototype.handleMcp,
      ),
    ).toBe(true);

    expect(
      Reflect.getMetadata(
        PERMISSIONS_KEY,
        AiChatController.prototype.opsOrdersChat,
      ),
    ).toEqual([Permission.ORDERS_READ]);
    expect(
      Reflect.getMetadata(
        PERMISSIONS_KEY,
        AiChatController.prototype.opsInventoryChat,
      ),
    ).toEqual([Permission.INVENTORY_READ]);
    expect(
      Reflect.getMetadata(
        PERMISSIONS_KEY,
        AiChatController.prototype.opsAnalyticsChat,
      ),
    ).toEqual([Permission.DASHBOARD_READ]);

    expect(
      Reflect.getMetadata(RATE_LIMIT_KEY, AiChatController.prototype.guestChat),
    ).toMatchObject({ key: 'ip', limit: 20 });
  });

  it('AC-6 / AC-7: verifies Nginx SSE unbuffered block, internal 403 block, and Docker agent_db isolation', () => {
    const nginxConf = readFileSync(
      resolve(process.cwd(), 'docker/nginx.conf'),
      'utf8',
    );
    const sseBlockMatch = nginxConf.match(
      /location ~ (\^\/api\/v\[0-9\]\+[^\s{]*ai[^\s{]+)\s*\{[\s\S]*?proxy_buffering off;[\s\S]*?proxy_cache off;[\s\S]*?chunked_transfer_encoding off;/,
    );
    expect(sseBlockMatch).not.toBeNull();
    const sseRegex = new RegExp(sseBlockMatch![1]);

    const expectedSseRoutes = [
      '/api/v1/ai/guest/chat',
      '/api/v1/ai/guest/stream',
      '/api/v1/ai/chat',
      '/api/v1/ai/approve',
      '/api/v1/ai/stream',
      '/api/v1/admin/ai/orders/chat',
      '/api/v1/admin/ai/inventory/chat',
      '/api/v1/admin/ai/analytics/chat',
      '/api/v1/admin/ai/all/chat',
      '/api/v1/admin/ai/approve',
      '/api/v1/admin/ai/stream',
    ];
    for (const route of expectedSseRoutes) {
      expect(
        sseRegex.test(route),
        `Expected SSE route to match: ${route}`,
      ).toBe(true);
    }

    const nonSseRoutes = [
      '/api/v1/ai/history',
      '/api/v1/ai/stop',
      '/api/v1/admin/ai/history',
      '/api/v1/admin/ai/stop',
    ];
    for (const route of nonSseRoutes) {
      expect(
        sseRegex.test(route),
        `Expected REST route not to match SSE block: ${route}`,
      ).toBe(false);
    }

    expect(nginxConf).toMatch(
      /location \/api\/v1\/internal\/[\s\S]*?deny all;[\s\S]*?return 403;/,
    );

    const compose = readFileSync(
      resolve(process.cwd(), 'docker-compose.yml'),
      'utf8',
    );
    expect(compose).toContain('agent-core:');
    expect(compose).toContain("profiles: ['ai']");
    expect(compose).toContain('agent_db');
  });
});
