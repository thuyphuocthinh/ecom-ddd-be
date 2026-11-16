import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UpdateRoleHandler } from './update-role.handler.js';
import { UpdateRoleCommand } from './update-role.command.js';
import {
  type IRoleRepository,
  type IPermissionRepository,
} from '../../domain/repositories/role.repository.interface.js';
import {
  DomainException,
  AuthErrorCodes,
  type RolePermissionCacheService,
} from '@/core/index.js';

describe('UpdateRoleHandler', () => {
  let handler: UpdateRoleHandler;
  let roleRepo: {
    findById: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    updatePermissions: ReturnType<typeof vi.fn>;
  };
  let permissionRepo: {
    findByIds: ReturnType<typeof vi.fn>;
  };
  let rolePermissionCache: {
    evictRole: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    roleRepo = {
      findById: vi.fn(),
      update: vi.fn(),
      updatePermissions: vi.fn(),
    };
    permissionRepo = {
      findByIds: vi.fn(),
    };
    rolePermissionCache = {
      evictRole: vi.fn(),
    };
    handler = new UpdateRoleHandler(
      roleRepo as unknown as IRoleRepository,
      permissionRepo as unknown as IPermissionRepository,
      rolePermissionCache as unknown as RolePermissionCacheService,
    );
  });

  it('throws ROLE_NOT_FOUND (AUTH-025) when role does not exist', async () => {
    roleRepo.findById.mockResolvedValue(null);

    const command = new UpdateRoleCommand('non-existent-id', {
      name: 'Tên mới',
    });

    await expect(handler.execute(command)).rejects.toThrow(
      expect.objectContaining({
        code: AuthErrorCodes.ROLE_NOT_FOUND.code,
      } as Partial<DomainException>),
    );
  });

  it('updates role name and description successfully', async () => {
    roleRepo.findById.mockResolvedValue({
      id: 'role-1',
      code: 'OPS_MANAGER',
      name: 'Quản lý Vận hành',
      description: 'Mô tả cũ',
    });
    roleRepo.update.mockResolvedValue(undefined);

    const command = new UpdateRoleCommand('role-1', {
      name: 'Giám đốc Vận hành',
      description: 'Mô tả cập nhật',
    });

    const result = await handler.execute(command);

    expect(result.success).toBe(true);
    expect(roleRepo.update).toHaveBeenCalledWith('role-1', {
      name: 'Giám đốc Vận hành',
      description: 'Mô tả cập nhật',
    });
  });

  it('updates permissions and evicts tiered cache for the role', async () => {
    roleRepo.findById.mockResolvedValue({
      id: 'role-1',
      code: 'WAREHOUSE_STAFF',
      name: 'Thủ kho',
    });
    permissionRepo.findByIds.mockResolvedValue([
      { id: 'p1', code: 'inventory:read' },
      { id: 'p2', code: 'inventory:adjust' },
    ]);
    roleRepo.updatePermissions.mockResolvedValue(undefined);
    rolePermissionCache.evictRole.mockResolvedValue(undefined);

    const command = new UpdateRoleCommand('role-1', {
      permissionIds: ['p1', 'p2'],
    });

    const result = await handler.execute(command);

    expect(result.success).toBe(true);
    expect(roleRepo.updatePermissions).toHaveBeenCalledWith('role-1', [
      'p1',
      'p2',
    ]);
    expect(rolePermissionCache.evictRole).toHaveBeenCalledWith(
      'WAREHOUSE_STAFF',
    );
  });
});
