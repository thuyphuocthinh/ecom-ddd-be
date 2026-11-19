import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GetAdminMeHandler } from './get-admin-me.handler.js';
import { GetAdminMeQuery } from './get-admin-me.query.js';
import { UserErrorCodes } from '@/core/domain/exceptions/error-codes.js';

describe('GetAdminMeHandler', () => {
  let handler: GetAdminMeHandler;
  let userRepo: any;
  let roleRepo: any;
  let rolePermissionCache: any;

  beforeEach(() => {
    userRepo = {
      findById: vi.fn(),
    };
    roleRepo = {
      findRolesByUserId: vi.fn(),
      findByCode: vi.fn(),
    };
    rolePermissionCache = {
      getPermissions: vi.fn(),
    };

    handler = new GetAdminMeHandler(userRepo, roleRepo, rolePermissionCache);
  });

  it('should return admin profile with assigned roles and aggregated permissions', async () => {
    const mockUser = {
      id: 'usr-1',
      email: 'admin@ecom.vn',
      displayName: 'Admin User',
      avatarUrl: 'https://example.com/avatar.png',
      role: 'ADMIN',
    };
    userRepo.findById.mockResolvedValue(mockUser);

    const mockRoles = [
      {
        id: 'role-1',
        code: 'ORDER_MANAGER',
        name: 'Order Manager',
      },
      {
        id: 'role-2',
        code: 'CATALOG_MANAGER',
        name: 'Catalog Manager',
      },
    ];
    roleRepo.findRolesByUserId.mockResolvedValue(mockRoles);

    rolePermissionCache.getPermissions.mockImplementation(
      async (code: string) => {
        if (code === 'ORDER_MANAGER')
          return new Set(['orders:read', 'orders:update']);
        if (code === 'CATALOG_MANAGER')
          return new Set(['catalog:read', 'catalog:update', 'orders:read']);
        return new Set([]);
      },
    );

    const result = await handler.execute(new GetAdminMeQuery('usr-1'));

    expect(result).toEqual({
      id: 'usr-1',
      email: 'admin@ecom.vn',
      displayName: 'Admin User',
      avatarUrl: 'https://example.com/avatar.png',
      roles: [
        { id: 'role-1', code: 'ORDER_MANAGER', name: 'Order Manager' },
        { id: 'role-2', code: 'CATALOG_MANAGER', name: 'Catalog Manager' },
      ],
      // Deduplicated & sorted permissions
      permissions: [
        'catalog:read',
        'catalog:update',
        'orders:read',
        'orders:update',
      ],
    });
    expect(rolePermissionCache.getPermissions).toHaveBeenCalledTimes(2);
  });

  it('should fallback to legacy user.role if user has no entries in user_roles', async () => {
    const mockUser = {
      id: 'usr-2',
      email: 'super@ecom.vn',
      displayName: 'Super Admin',
      avatarUrl: null,
      role: 'SUPER_ADMIN',
    };
    userRepo.findById.mockResolvedValue(mockUser);
    roleRepo.findRolesByUserId.mockResolvedValue([]);
    roleRepo.findByCode.mockResolvedValue({
      id: 'role-super',
      code: 'SUPER_ADMIN',
      name: 'Super Admin',
    });
    rolePermissionCache.getPermissions.mockResolvedValue(
      new Set(['system:manage']),
    );

    const result = await handler.execute(new GetAdminMeQuery('usr-2'));

    expect(roleRepo.findByCode).toHaveBeenCalledWith('SUPER_ADMIN');
    expect(result.roles).toEqual([
      { id: 'role-super', code: 'SUPER_ADMIN', name: 'Super Admin' },
    ]);
    expect(result.permissions).toEqual(['system:manage']);
  });

  it('should throw FORBIDDEN_RESOURCE when user is a customer with no admin roles', async () => {
    const mockCustomer = {
      id: 'cust-1',
      email: 'customer@gmail.com',
      displayName: 'Customer User',
      avatarUrl: null,
      role: 'CUSTOMER',
    };
    userRepo.findById.mockResolvedValue(mockCustomer);
    roleRepo.findRolesByUserId.mockResolvedValue([]);
    roleRepo.findByCode.mockResolvedValue({
      id: 'role-cust',
      code: 'CUSTOMER',
      name: 'Customer',
    });

    await expect(
      handler.execute(new GetAdminMeQuery('cust-1')),
    ).rejects.toThrow();
  });

  it('should throw USER_NOT_FOUND when user does not exist', async () => {
    userRepo.findById.mockResolvedValue(null);

    await expect(
      handler.execute(new GetAdminMeQuery('invalid')),
    ).rejects.toThrow();
  });
});
