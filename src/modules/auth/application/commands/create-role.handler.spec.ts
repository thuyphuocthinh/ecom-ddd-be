import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CreateRoleHandler } from './create-role.handler.js';
import { CreateRoleCommand } from './create-role.command.js';
import {
  type IRoleRepository,
  type IPermissionRepository,
} from '../../domain/repositories/role.repository.interface.js';
import { DomainException, AuthErrorCodes } from '@/core/index.js';

describe('CreateRoleHandler', () => {
  let handler: CreateRoleHandler;
  let roleRepo: {
    findByCode: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };
  let permissionRepo: {
    findByIds: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    roleRepo = {
      findByCode: vi.fn(),
      save: vi.fn(),
    };
    permissionRepo = {
      findByIds: vi.fn(),
    };
    handler = new CreateRoleHandler(
      roleRepo as unknown as IRoleRepository,
      permissionRepo as unknown as IPermissionRepository,
    );
  });

  it('creates a custom role successfully with uppercase code and isSystem=false', async () => {
    roleRepo.findByCode.mockResolvedValue(null);
    permissionRepo.findByIds.mockResolvedValue([
      { id: 'p1', code: 'orders:read' },
      { id: 'p2', code: 'orders:update_status' },
    ]);
    roleRepo.save.mockResolvedValue(undefined);

    const command = new CreateRoleCommand({
      code: 'livestream_host',
      name: 'Cộng tác viên Livestream',
      description: 'Chuyên viên live bán hàng',
      permissionIds: ['p1', 'p2', 'p_invalid'],
    });

    const result = await handler.execute(command);

    expect(result.code).toBe('LIVESTREAM_HOST');
    expect(result.name).toBe('Cộng tác viên Livestream');
    expect(result.id).toBeDefined();

    expect(roleRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'LIVESTREAM_HOST',
        name: 'Cộng tác viên Livestream',
        isSystem: false,
      }),
      ['p1', 'p2'],
    );
  });

  it('throws ROLE_ALREADY_EXISTS (AUTH-026) when role code already exists', async () => {
    roleRepo.findByCode.mockResolvedValue({
      id: 'existing-id',
      code: 'WAREHOUSE_STAFF',
    });

    const command = new CreateRoleCommand({
      code: 'WAREHOUSE_STAFF',
      name: 'Thủ kho mới',
    });

    await expect(handler.execute(command)).rejects.toThrow(
      expect.objectContaining({
        code: AuthErrorCodes.ROLE_ALREADY_EXISTS.code,
      } as Partial<DomainException>),
    );

    expect(roleRepo.save).not.toHaveBeenCalled();
  });
});
