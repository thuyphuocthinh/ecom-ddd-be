import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { PermissionsGuard } from './permissions.guard.js';
import { Permission } from '../../domain/types/permissions.js';
import { DomainException, AuthErrorCodes } from '../../index.js';
import { RolePermissionCacheService } from '../../infrastructure/redis/role-permission-cache.service.js';

const makeContext = (user: object | null) => {
  const req = { user } as any;
  return {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => () => {},
    getClass: () => () => {},
  } as unknown as ExecutionContext;
};

describe('PermissionsGuard', () => {
  let guard: PermissionsGuard;
  let reflector: { getAllAndOverride: ReturnType<typeof vi.fn> };
  let mockCacheService: {
    getPermissions: ReturnType<typeof vi.fn>;
    evictRole: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    reflector = { getAllAndOverride: vi.fn() };
    mockCacheService = {
      getPermissions: vi.fn().mockImplementation(async (role: string) => {
        if (role === UserRole.ORDER_PROCESSOR) {
          return new Set([
            Permission.ORDERS_READ,
            Permission.ORDERS_UPDATE_STATUS,
          ]);
        }
        return new Set();
      }),
      evictRole: vi.fn(),
    };
    guard = new PermissionsGuard(
      reflector as unknown as Reflector,
      mockCacheService as unknown as RolePermissionCacheService,
    );
  });

  it('returns true when route does not require any permissions', async () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);
    const ctx = makeContext({ id: 'u1', role: UserRole.CUSTOMER });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it('bypasses permission checks for SUPER_ADMIN', async () => {
    reflector.getAllAndOverride.mockReturnValue([Permission.BACKUPS_CREATE]);
    const ctx = makeContext({ id: 'u1', role: UserRole.SUPER_ADMIN });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(mockCacheService.getPermissions).not.toHaveBeenCalled();
  });

  it('bypasses permission checks for legacy ADMIN', async () => {
    reflector.getAllAndOverride.mockReturnValue([Permission.ORDERS_CANCEL]);
    const ctx = makeContext({ id: 'u1', role: UserRole.ADMIN });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(mockCacheService.getPermissions).not.toHaveBeenCalled();
  });

  it('returns true when user has all required permissions from cache', async () => {
    reflector.getAllAndOverride.mockReturnValue([
      Permission.ORDERS_READ,
      Permission.ORDERS_UPDATE_STATUS,
    ]);
    const ctx = makeContext({ id: 'u1', role: UserRole.ORDER_PROCESSOR });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(mockCacheService.getPermissions).toHaveBeenCalledWith(
      UserRole.ORDER_PROCESSOR,
    );
  });

  it('throws FORBIDDEN_RESOURCE (AUTH-020) when user lacks any required permission', async () => {
    reflector.getAllAndOverride.mockReturnValue([
      Permission.ORDERS_READ,
      Permission.ORDERS_CANCEL, // ORDER_PROCESSOR does not have cancel
    ]);
    const ctx = makeContext({ id: 'u1', role: UserRole.ORDER_PROCESSOR });
    await expect(guard.canActivate(ctx)).rejects.toThrow(
      expect.objectContaining({
        code: AuthErrorCodes.FORBIDDEN_RESOURCE.code,
      } as Partial<DomainException>),
    );
  });

  it('throws UNAUTHORIZED_ACCESS when user context is missing from request', async () => {
    reflector.getAllAndOverride.mockReturnValue([Permission.ORDERS_READ]);
    const ctx = makeContext(null);
    await expect(guard.canActivate(ctx)).rejects.toThrow(
      expect.objectContaining({
        code: AuthErrorCodes.UNAUTHORIZED_ACCESS.code,
      } as Partial<DomainException>),
    );
  });
});
