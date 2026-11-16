import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { UpdateRoleCommand } from './update-role.command.js';
import {
  type IRoleRepository,
  ROLE_REPOSITORY,
  type IPermissionRepository,
  PERMISSION_REPOSITORY,
} from '../../domain/repositories/role.repository.interface.js';
import {
  DomainException,
  AuthErrorCodes,
  RolePermissionCacheService,
} from '@/core/index.js';

@CommandHandler(UpdateRoleCommand)
export class UpdateRoleHandler implements ICommandHandler<UpdateRoleCommand> {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepo: IRoleRepository,
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepo: IPermissionRepository,
    private readonly rolePermissionCache: RolePermissionCacheService,
  ) {}

  async execute(command: UpdateRoleCommand): Promise<{ success: boolean }> {
    const { roleId, dto } = command;

    const role = await this.roleRepo.findById(roleId);
    if (!role) {
      throw new DomainException(
        AuthErrorCodes.ROLE_NOT_FOUND,
        `Role with ID [${roleId}] was not found`,
      );
    }

    if (dto.name !== undefined || dto.description !== undefined) {
      await this.roleRepo.update(role.id, {
        name: dto.name?.trim(),
        description: dto.description?.trim(),
      });
    }

    if (dto.permissionIds !== undefined) {
      const validPermissions = await this.permissionRepo.findByIds(
        dto.permissionIds,
      );
      const validIds = validPermissions.map((p) => p.id);
      await this.roleRepo.updatePermissions(role.id, validIds);

      // Invalidate tiered cache for this role
      await this.rolePermissionCache.evictRole(role.code);
    }

    return { success: true };
  }
}
