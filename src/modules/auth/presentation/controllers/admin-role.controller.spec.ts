import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { AdminRoleController } from './admin-role.controller.js';
import {
  ListPermissionsQuery,
  ListRolesQuery,
} from '../../application/index.js';
import { CreateRoleDto, UpdateRoleDto } from '../dtos/admin-role.dto.js';

describe('AdminRoleController', () => {
  let controller: AdminRoleController;
  let commandBus: { execute: ReturnType<typeof vi.fn> };
  let queryBus: { execute: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    commandBus = { execute: vi.fn() };
    queryBus = { execute: vi.fn() };
    controller = new AdminRoleController(
      commandBus as unknown as CommandBus,
      queryBus as unknown as QueryBus,
    );
  });

  it('delegates listPermissions to QueryBus', async () => {
    const mockTree = { orders: [{ id: 'p1', code: 'orders:read' }] };
    queryBus.execute.mockResolvedValue(mockTree);

    const result = await controller.listPermissions();

    expect(result).toBe(mockTree);
    expect(queryBus.execute).toHaveBeenCalledWith(
      expect.any(ListPermissionsQuery),
    );
  });

  it('delegates listRoles to QueryBus', async () => {
    const mockRoles = [{ id: 'r1', code: 'SUPER_ADMIN' }];
    queryBus.execute.mockResolvedValue(mockRoles);

    const result = await controller.listRoles();

    expect(result).toBe(mockRoles);
    expect(queryBus.execute).toHaveBeenCalledWith(expect.any(ListRolesQuery));
  });

  it('delegates getRole to QueryBus with role id', async () => {
    const mockRole = { id: 'r1', code: 'SUPER_ADMIN', permissionIds: ['p1'] };
    queryBus.execute.mockResolvedValue(mockRole);

    const result = await controller.getRole('r1');

    expect(result).toBe(mockRole);
    expect(queryBus.execute).toHaveBeenCalledWith(
      expect.objectContaining({ roleId: 'r1' }),
    );
  });

  it('delegates createRole to CommandBus with dto', async () => {
    const dto: CreateRoleDto = {
      code: 'LIVESTREAM_HOST',
      name: 'Host Live',
      permissionIds: ['p1'],
    };
    commandBus.execute.mockResolvedValue({ id: 'new-id', ...dto });

    const result = await controller.createRole(dto);

    expect(result).toEqual({ id: 'new-id', ...dto });
    expect(commandBus.execute).toHaveBeenCalledWith(
      expect.objectContaining({ dto }),
    );
  });

  it('delegates updateRole to CommandBus with id and dto', async () => {
    const dto: UpdateRoleDto = {
      name: 'Host Live Mới',
      permissionIds: ['p1', 'p2'],
    };
    commandBus.execute.mockResolvedValue({ success: true });

    const result = await controller.updateRole('role-1', dto);

    expect(result).toEqual({ success: true });
    expect(commandBus.execute).toHaveBeenCalledWith(
      expect.objectContaining({ roleId: 'role-1', dto }),
    );
  });

  it('delegates deleteRole to CommandBus with id', async () => {
    commandBus.execute.mockResolvedValue({ success: true });

    const result = await controller.deleteRole('role-1');

    expect(result).toEqual({ success: true });
    expect(commandBus.execute).toHaveBeenCalledWith(
      expect.objectContaining({ roleId: 'role-1' }),
    );
  });
});
