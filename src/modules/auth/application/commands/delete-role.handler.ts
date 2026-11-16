import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { DeleteRoleCommand } from './delete-role.command.js';
import {
  type IRoleRepository,
  ROLE_REPOSITORY,
} from '../../domain/repositories/role.repository.interface.js';
import {
  DomainException,
  AuthErrorCodes,
  RolePermissionCacheService,
} from '@/core/index.js';

@CommandHandler(DeleteRoleCommand)
export class DeleteRoleHandler implements ICommandHandler<DeleteRoleCommand> {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepo: IRoleRepository,
    private readonly rolePermissionCache: RolePermissionCacheService,
  ) {}

  async execute(command: DeleteRoleCommand): Promise<{ success: boolean }> {
    const { roleId } = command;

    const role = await this.roleRepo.findById(roleId);
    if (!role) {
      throw new DomainException(
        AuthErrorCodes.ROLE_NOT_FOUND,
        `Role with ID [${roleId}] was not found`,
      );
    }

    if (role.isSystem) {
      throw new DomainException(
        AuthErrorCodes.SYSTEM_ROLE_CANNOT_BE_MODIFIED,
        'Vai trò hệ thống không được phép xóa',
      );
    }

    const assignedUsersCount = await this.roleRepo.countUsersAssigned(role.id);
    if (assignedUsersCount > 0) {
      throw new DomainException(
        AuthErrorCodes.ROLE_HAS_ASSIGNED_USERS,
        `Không thể xóa vai trò này vì đang có ${assignedUsersCount} nhân viên trực thuộc`,
      );
    }

    await this.roleRepo.delete(role.id);
    await this.rolePermissionCache.evictRole(role.code);

    return { success: true };
  }
}
