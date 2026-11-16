import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { PermissionsGuard } from './permissions.guard.js';
import { Permission } from '../../domain/types/permissions.js';
import { DomainException, AuthErrorCodes } from '../../index.js';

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

  beforeEach(() => {
    reflector = { getAllAndOverride: vi.fn() };
    guard = new PermissionsGuard(reflector as unknown as Reflector);
  });

  it('returns true when route does not require any permissions', () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);
    const ctx = makeContext({ id: 'u1', role: UserRole.CUSTOMER });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('bypasses permission checks for SUPER_ADMIN', () => {
    reflector.getAllAndOverride.mockReturnValue([Permission.BACKUPS_CREATE]);
    const ctx = makeContext({ id: 'u1', role: UserRole.SUPER_ADMIN });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('bypasses permission checks for legacy ADMIN', () => {
    reflector.getAllAndOverride.mockReturnValue([Permission.ORDERS_CANCEL]);
    const ctx = makeContext({ id: 'u1', role: UserRole.ADMIN });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('returns true when user has all required permissions', () => {
    reflector.getAllAndOverride.mockReturnValue([
      Permission.ORDERS_READ,
      Permission.ORDERS_UPDATE_STATUS,
    ]);
    const ctx = makeContext({ id: 'u1', role: UserRole.ORDER_PROCESSOR });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('throws FORBIDDEN_RESOURCE (AUTH-020) when user lacks any required permission', () => {
    reflector.getAllAndOverride.mockReturnValue([
      Permission.ORDERS_READ,
      Permission.ORDERS_CANCEL, // ORDER_PROCESSOR does not have cancel
    ]);
    const ctx = makeContext({ id: 'u1', role: UserRole.ORDER_PROCESSOR });
    expect(() => guard.canActivate(ctx)).toThrow(
      expect.objectContaining({
        code: AuthErrorCodes.FORBIDDEN_RESOURCE.code,
      } as Partial<DomainException>),
    );
  });

  it('throws UNAUTHORIZED_ACCESS when user context is missing from request', () => {
    reflector.getAllAndOverride.mockReturnValue([Permission.ORDERS_READ]);
    const ctx = makeContext(null);
    expect(() => guard.canActivate(ctx)).toThrow(
      expect.objectContaining({
        code: AuthErrorCodes.UNAUTHORIZED_ACCESS.code,
      } as Partial<DomainException>),
    );
  });
});
