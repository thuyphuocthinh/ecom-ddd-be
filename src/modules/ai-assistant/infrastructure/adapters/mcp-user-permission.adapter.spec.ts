import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryBus } from '@nestjs/cqrs';
import { UserRole } from '@prisma/client';
import { Permission, RolePermissionCacheService } from '@/core/index.js';
import { GetMeQuery } from '../../../users/application/index.js';
import { McpUserPermissionAdapter } from './mcp-user-permission.adapter.js';

describe('McpUserPermissionAdapter', () => {
  let queryBus: { execute: ReturnType<typeof vi.fn> };
  let rolePermissionCache: { getPermissions: ReturnType<typeof vi.fn> };
  let adapter: McpUserPermissionAdapter;

  beforeEach(() => {
    queryBus = { execute: vi.fn() };
    rolePermissionCache = { getPermissions: vi.fn() };
    adapter = new McpUserPermissionAdapter(
      queryBus as unknown as QueryBus,
      rolePermissionCache as unknown as RolePermissionCacheService,
    );
  });

  it('returns false and empty scopes when user is not found or query throws', async () => {
    queryBus.execute.mockResolvedValueOnce(null);
    expect(
      await adapter.hasAllPermissions('u-missing', [Permission.ORDERS_READ]),
    ).toBe(false);
    expect(queryBus.execute).toHaveBeenCalledWith(new GetMeQuery('u-missing'));

    queryBus.execute.mockRejectedValueOnce(new Error('Not found'));
    expect(await adapter.getGrantedOpsScopes('u-err')).toEqual([]);
  });

  it('returns false and empty scopes when user is inactive', async () => {
    queryBus.execute.mockResolvedValue({
      id: 'u-1',
      role: UserRole.SUPER_ADMIN,
      isActive: false,
    });

    expect(
      await adapter.hasAllPermissions('u-1', [Permission.ORDERS_READ]),
    ).toBe(false);
    expect(await adapter.getGrantedOpsScopes('u-1')).toEqual([]);
    expect(rolePermissionCache.getPermissions).not.toHaveBeenCalled();
  });

  it('grants all permissions and all ops scopes to SUPER_ADMIN and ADMIN', async () => {
    for (const role of [UserRole.SUPER_ADMIN, UserRole.ADMIN]) {
      queryBus.execute.mockResolvedValue({
        id: 'u-admin',
        role,
        isActive: true,
      });

      expect(
        await adapter.hasAllPermissions('u-admin', [
          Permission.ORDERS_READ,
          Permission.INVENTORY_READ,
          Permission.DASHBOARD_READ,
        ]),
      ).toBe(true);
      expect(await adapter.getGrantedOpsScopes('u-admin')).toEqual([
        'ops:orders:read',
        'ops:inventory:read',
        'ops:analytics:read',
        'ops:orders:write',
        'ops:orders:update_status',
        'ops:inventory:adjust',
        'ops:support:read',
        'ops:support:write',
        'ops:products:read',
        'ops:products:update',
        'ops:vouchers:read',
        'ops:vouchers:update',
      ]);
    }
    expect(rolePermissionCache.getPermissions).not.toHaveBeenCalled();
  });

  it('checks cached role permissions accurately for non-admin users', async () => {
    queryBus.execute.mockResolvedValue({
      id: 'u-staff',
      role: UserRole.ORDER_PROCESSOR,
      isActive: true,
    });
    rolePermissionCache.getPermissions.mockResolvedValue(
      new Set([Permission.ORDERS_READ, Permission.DASHBOARD_READ]),
    );

    expect(
      await adapter.hasAllPermissions('u-staff', [Permission.ORDERS_READ]),
    ).toBe(true);
    expect(
      await adapter.hasAllPermissions('u-staff', [
        Permission.ORDERS_READ,
        Permission.INVENTORY_READ,
      ]),
    ).toBe(false);
    expect(await adapter.getGrantedOpsScopes('u-staff')).toEqual([
      'ops:orders:read',
      'ops:analytics:read',
    ]);
  });

  it('returns empty scopes for regular customer without ops permissions', async () => {
    queryBus.execute.mockResolvedValue({
      id: 'u-cust',
      role: UserRole.CUSTOMER,
      isActive: true,
    });
    rolePermissionCache.getPermissions.mockResolvedValue(new Set<string>());

    expect(await adapter.getGrantedOpsScopes('u-cust')).toEqual([]);
  });
});
