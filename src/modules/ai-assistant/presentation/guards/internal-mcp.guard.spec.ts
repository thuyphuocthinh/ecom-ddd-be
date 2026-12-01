import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiAssistantErrorCodes, Permission } from '@/core/index.js';
import type { IMcpUserPermissionPort } from '../../application/ports/mcp-user-permission.port.js';
import { DelegationTokenService } from '../../application/services/delegation-token.service.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';
import {
  InternalMcpGuard,
  type McpAuthenticatedRequest,
} from './internal-mcp.guard.js';

function createContext(
  request: Partial<McpAuthenticatedRequest>,
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('InternalMcpGuard', () => {
  let configValues: Record<string, string | undefined>;
  let configService: ConfigService;
  let delegationTokenService: { verifyToken: ReturnType<typeof vi.fn> };
  let userPermissionPort: {
    hasAllPermissions: ReturnType<typeof vi.fn>;
    getGrantedOpsScopes: ReturnType<typeof vi.fn>;
  };
  let guard: InternalMcpGuard;

  beforeEach(() => {
    configValues = {
      MCP_SERVER_INTERNAL_API_KEY: 'current-secret-key',
      MCP_SERVER_INTERNAL_API_KEY_NEXT: 'next-secret-key',
    };
    configService = {
      get: vi.fn((key: string) => configValues[key]),
    } as unknown as ConfigService;
    delegationTokenService = { verifyToken: vi.fn() };
    userPermissionPort = {
      hasAllPermissions: vi.fn(),
      getGrantedOpsScopes: vi.fn(),
    };
    guard = new InternalMcpGuard(
      configService,
      delegationTokenService as unknown as DelegationTokenService,
      userPermissionPort as unknown as IMcpUserPermissionPort,
    );
  });

  it('throws AI-001 NOT_CONFIGURED when no internal API key is configured', async () => {
    configValues = {};
    const req: Partial<McpAuthenticatedRequest> = {
      headers: { 'x-internal-api-key': 'anything' },
      params: { domain: 'guest' },
    };

    await expect(guard.canActivate(createContext(req))).rejects.toMatchObject({
      code: AiAssistantErrorCodes.NOT_CONFIGURED.code,
    });
  });

  it('throws AI-004 INVALID_INTERNAL_API_KEY when header is missing or wrong', async () => {
    const missingReq: Partial<McpAuthenticatedRequest> = {
      headers: {},
      params: { domain: 'guest' },
    };
    await expect(
      guard.canActivate(createContext(missingReq)),
    ).rejects.toMatchObject({
      code: AiAssistantErrorCodes.INVALID_INTERNAL_API_KEY.code,
    });

    const wrongReq: Partial<McpAuthenticatedRequest> = {
      headers: { 'x-internal-api-key': 'wrong-key' },
      params: { domain: 'guest' },
    };
    await expect(
      guard.canActivate(createContext(wrongReq)),
    ).rejects.toMatchObject({
      code: AiAssistantErrorCodes.INVALID_INTERNAL_API_KEY.code,
    });
  });

  it('accepts rotation next key for guest domain and attaches mcpAuth without Bearer token', async () => {
    const req: Partial<McpAuthenticatedRequest> = {
      headers: { 'x-internal-api-key': 'next-secret-key' },
      params: { domain: 'guest' },
    };

    await expect(guard.canActivate(createContext(req))).resolves.toBe(true);
    expect(req.mcpAuth).toEqual({ domain: 'guest' });
    expect(delegationTokenService.verifyToken).not.toHaveBeenCalled();
  });

  it('throws AI-007 UNSUPPORTED_MCP_DOMAIN for unknown domain', async () => {
    const req: Partial<McpAuthenticatedRequest> = {
      headers: { 'x-internal-api-key': 'current-secret-key' },
      params: { domain: 'billing-hack' },
    };

    await expect(guard.canActivate(createContext(req))).rejects.toMatchObject({
      code: AiAssistantErrorCodes.UNSUPPORTED_MCP_DOMAIN.code,
    });
  });

  it('throws AI-005 INVALID_DELEGATION_TOKEN when customer/ops request lacks Bearer token', async () => {
    const req: Partial<McpAuthenticatedRequest> = {
      headers: { 'x-internal-api-key': 'current-secret-key' },
      params: { domain: 'customer' },
    };

    await expect(guard.canActivate(createContext(req))).rejects.toMatchObject({
      code: AiAssistantErrorCodes.INVALID_DELEGATION_TOKEN.code,
    });
  });

  it('verifies customer scopes case-insensitively and binds userId on mcpAuth', async () => {
    delegationTokenService.verifyToken.mockResolvedValue({
      sub: 'cust-42',
      aud: 'ecom-mcp',
      iss: 'ecom-api',
      scope: 'catalog:read cart:write order:read',
      jti: 'jti-1',
    });
    const req: Partial<McpAuthenticatedRequest> = {
      headers: {
        'x-internal-api-key': 'current-secret-key',
        authorization: 'bearer jwt-customer-token',
      },
      params: { domain: 'customer' },
    };

    await expect(guard.canActivate(createContext(req))).resolves.toBe(true);
    expect(delegationTokenService.verifyToken).toHaveBeenCalledWith(
      'jwt-customer-token',
      ['catalog:read', 'cart:write', 'order:read'],
    );
    expect(req.mcpAuth).toEqual({ domain: 'customer', userId: 'cust-42' });
    expect(userPermissionPort.hasAllPermissions).not.toHaveBeenCalled();
  });

  it('throws AI-006 when ops token scope passes but live RBAC was revoked', async () => {
    delegationTokenService.verifyToken.mockResolvedValue({
      sub: 'staff-9',
      aud: 'ecom-mcp',
      iss: 'ecom-api',
      scope: 'ops:orders:read',
      jti: 'jti-2',
    });
    userPermissionPort.hasAllPermissions.mockResolvedValue(false);

    const req: Partial<McpAuthenticatedRequest> = {
      headers: {
        'x-internal-api-key': 'current-secret-key',
        authorization: 'Bearer ops-jwt',
      },
      params: { domain: 'ops-orders' },
    };

    await expect(guard.canActivate(createContext(req))).rejects.toMatchObject({
      code: AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE.code,
    });
    expect(userPermissionPort.hasAllPermissions).toHaveBeenCalledWith(
      'staff-9',
      [Permission.ORDERS_READ],
    );
  });

  it('allows ops domain when delegation token and live RBAC both pass', async () => {
    delegationTokenService.verifyToken.mockResolvedValue({
      sub: 'admin-1',
      aud: 'ecom-mcp',
      iss: 'ecom-api',
      scope: 'ops:inventory:read',
      jti: 'jti-3',
    });
    userPermissionPort.hasAllPermissions.mockResolvedValue(true);

    const req: Partial<McpAuthenticatedRequest> = {
      headers: {
        'x-internal-api-key': 'current-secret-key',
        authorization: 'Bearer ops-inv-jwt',
      },
      params: { domain: 'ops-inventory' },
    };

    await expect(guard.canActivate(createContext(req))).resolves.toBe(true);
    expect(delegationTokenService.verifyToken).toHaveBeenCalledWith(
      'ops-inv-jwt',
      ['ops:inventory:read'],
    );
    expect(userPermissionPort.hasAllPermissions).toHaveBeenCalledWith(
      'admin-1',
      [Permission.INVENTORY_READ],
    );
    expect(req.mcpAuth).toEqual({ domain: 'ops-inventory', userId: 'admin-1' });
  });

  it('propagates domain exceptions from delegation token verification', async () => {
    delegationTokenService.verifyToken.mockRejectedValue(
      new AiAssistantDomainException(
        AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE,
      ),
    );
    const req: Partial<McpAuthenticatedRequest> = {
      headers: {
        'x-internal-api-key': 'current-secret-key',
        authorization: 'Bearer weak-token',
      },
      params: { domain: 'ops-analytics' },
    };

    await expect(guard.canActivate(createContext(req))).rejects.toMatchObject({
      code: AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE.code,
    });
  });

  it('sets canWriteOrders only when ops-orders token has ops:orders:write AND live RBAC has ORDERS_CANCEL', async () => {
    delegationTokenService.verifyToken.mockResolvedValue({
      sub: 'admin-cancel',
      aud: 'ecom-mcp',
      iss: 'ecom-api',
      scope: 'ops:orders:read ops:orders:write',
      jti: 'jti-write-1',
    });
    userPermissionPort.hasAllPermissions
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true);

    const grantedReq: Partial<McpAuthenticatedRequest> = {
      headers: {
        'x-internal-api-key': 'current-secret-key',
        authorization: 'Bearer ops-orders-write-jwt',
      },
      params: { domain: 'ops-orders' },
    };

    await expect(guard.canActivate(createContext(grantedReq))).resolves.toBe(
      true,
    );
    expect(grantedReq.mcpAuth).toEqual({
      domain: 'ops-orders',
      userId: 'admin-cancel',
      canWriteOrders: true,
    });
    expect(userPermissionPort.hasAllPermissions).toHaveBeenNthCalledWith(
      2,
      'admin-cancel',
      [Permission.ORDERS_CANCEL],
    );

    // Revoked ORDERS_CANCEL still allows read-only ops-orders without canWriteOrders
    userPermissionPort.hasAllPermissions
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    const revokedReq: Partial<McpAuthenticatedRequest> = {
      headers: {
        'x-internal-api-key': 'current-secret-key',
        authorization: 'Bearer ops-orders-write-jwt',
      },
      params: { domain: 'ops-orders' },
    };

    await expect(guard.canActivate(createContext(revokedReq))).resolves.toBe(
      true,
    );
    expect(revokedReq.mcpAuth).toEqual({
      domain: 'ops-orders',
      userId: 'admin-cancel',
    });
  });
});
