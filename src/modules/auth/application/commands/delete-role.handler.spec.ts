import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DeleteRoleHandler } from './delete-role.handler.js';
import { DeleteRoleCommand } from './delete-role.command.js';
import { type IRoleRepository } from '../../domain/repositories/role.repository.interface.js';
import {
  DomainException,
  AuthErrorCodes,
  type RolePermissionCacheService,
} from '@/core/index.js';

describe('DeleteRoleHandler', () => {
  let handler: DeleteRoleHandler;
  let roleRepo: {
    findById: ReturnType<typeof vi.fn>;
    countUsersAssigned: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  let rolePermissionCache: {
    evictRole: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    roleRepo = {
      findById: vi.fn(),
      countUsersAssigned: vi.fn(),
      delete: vi.fn(),
    };
    rolePermissionCache = {
      evictRole: vi.fn(),
    };
    handler = new DeleteRoleHandler(
      roleRepo as unknown as IRoleRepository,
      rolePermissionCache as unknown as RolePermissionCacheService,
    );
  });

  it('throws ROLE_NOT_FOUND (AUTH-025) when role does not exist', async () => {
    roleRepo.findById.mockResolvedValue(null);

    const command = new DeleteRoleCommand('non-existent-id');

    await expect(handler.execute(command)).rejects.toThrow(
      expect.objectContaining({
        code: AuthErrorCodes.ROLE_NOT_FOUND.code,
      } as Partial<DomainException>),
    );
  });

  it('throws SYSTEM_ROLE_CANNOT_BE_MODIFIED (AUTH-027) when trying to delete system role', async () => {
    roleRepo.findById.mockResolvedValue({
      id: 'super-admin-id',
      code: 'SUPER_ADMIN',
      isSystem: true,
    });

    const command = new DeleteRoleCommand('super-admin-id');

    await expect(handler.execute(command)).rejects.toThrow(
      expect.objectContaining({
        code: AuthErrorCodes.SYSTEM_ROLE_CANNOT_BE_MODIFIED.code,
      } as Partial<DomainException>),
    );

    expect(roleRepo.delete).not.toHaveBeenCalled();
  });

  it('throws ROLE_HAS_ASSIGNED_USERS (AUTH-028) when role has active users', async () => {
    roleRepo.findById.mockResolvedValue({
      id: 'custom-role-id',
      code: 'CUSTOM_STAFF',
      isSystem: false,
    });
    roleRepo.countUsersAssigned.mockResolvedValue(5); // 5 users assigned

    const command = new DeleteRoleCommand('custom-role-id');

    await expect(handler.execute(command)).rejects.toThrow(
      expect.objectContaining({
        code: AuthErrorCodes.ROLE_HAS_ASSIGNED_USERS.code,
      } as Partial<DomainException>),
    );

    expect(roleRepo.delete).not.toHaveBeenCalled();
  });

  it('deletes custom role and evicts cache when role has no users', async () => {
    roleRepo.findById.mockResolvedValue({
      id: 'custom-role-id',
      code: 'OLD_INTERN',
      isSystem: false,
    });
    roleRepo.countUsersAssigned.mockResolvedValue(0);
    roleRepo.delete.mockResolvedValue(undefined);
    rolePermissionCache.evictRole.mockResolvedValue(undefined);

    const command = new DeleteRoleCommand('custom-role-id');

    const result = await handler.execute(command);

    expect(result.success).toBe(true);
    expect(roleRepo.delete).toHaveBeenCalledWith('custom-role-id');
    expect(rolePermissionCache.evictRole).toHaveBeenCalledWith('OLD_INTERN');
  });
});
