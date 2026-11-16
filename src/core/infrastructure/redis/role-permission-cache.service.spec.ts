import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RolePermissionCacheService } from './role-permission-cache.service.js';
import { TieredCacheService } from './tiered-cache.service.js';
import { IPermissionRepository } from '../../../modules/auth/domain/repositories/role.repository.interface.js';
import { CACHE } from './cache.constants.js';

describe('RolePermissionCacheService', () => {
  let service: RolePermissionCacheService;
  let tieredCache: {
    getOrSet: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  let permissionRepo: { findPermissionsByRoleCode: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    tieredCache = {
      getOrSet: vi.fn(),
      delete: vi.fn(),
    };
    permissionRepo = {
      findPermissionsByRoleCode: vi.fn(),
    };
    service = new RolePermissionCacheService(
      tieredCache as unknown as TieredCacheService,
      permissionRepo as unknown as IPermissionRepository,
    );
  });

  it('retrieves permissions using TieredCacheService.getOrSet and returns a Set', async () => {
    const roleCode = 'WAREHOUSE_STAFF';
    const mockPerms = ['inventory:read', 'inventory:adjust', 'products:read'];

    tieredCache.getOrSet.mockImplementation(async (key, _fetcher) => {
      expect(key).toBe(CACHE.AUTH.KEYS.ROLE_PERMISSIONS(roleCode));
      return mockPerms;
    });

    const result = await service.getPermissions(roleCode);

    expect(result).toBeInstanceOf(Set);
    expect(result.size).toBe(3);
    expect(result.has('inventory:read')).toBe(true);
    expect(result.has('inventory:adjust')).toBe(true);
    expect(result.has('orders:cancel')).toBe(false);
  });

  it('triggers the fetcher on cache miss and delegates to permission repository', async () => {
    const roleCode = 'ORDER_PROCESSOR';
    const mockPerms = ['orders:read', 'orders:update_status'];
    permissionRepo.findPermissionsByRoleCode.mockResolvedValue(mockPerms);

    tieredCache.getOrSet.mockImplementation(async (_key, fetcher) => {
      return await fetcher();
    });

    const result = await service.getPermissions(roleCode);

    expect(permissionRepo.findPermissionsByRoleCode).toHaveBeenCalledWith(
      roleCode,
    );
    expect(result.has('orders:read')).toBe(true);
    expect(result.has('orders:update_status')).toBe(true);
  });

  it('evicts role permission cache across L1 and L2 via tieredCache.delete', async () => {
    const roleCode = 'CATALOG_MANAGER';
    tieredCache.delete.mockResolvedValue(undefined);

    await service.evictRole(roleCode);

    expect(tieredCache.delete).toHaveBeenCalledWith(
      CACHE.AUTH.KEYS.ROLE_PERMISSIONS(roleCode),
    );
  });
});
