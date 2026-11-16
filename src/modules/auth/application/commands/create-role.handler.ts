import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { CreateRoleCommand } from './create-role.command.js';
import {
  type IRoleRepository,
  ROLE_REPOSITORY,
  type IPermissionRepository,
  PERMISSION_REPOSITORY,
  type RoleData,
} from '../../domain/repositories/role.repository.interface.js';
import { DomainException, AuthErrorCodes, snowflake } from '@/core/index.js';

@CommandHandler(CreateRoleCommand)
export class CreateRoleHandler implements ICommandHandler<CreateRoleCommand> {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepo: IRoleRepository,
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepo: IPermissionRepository,
  ) {}

  async execute(
    command: CreateRoleCommand,
  ): Promise<{ id: string; code: string; name: string }> {
    const { dto } = command;
    const code = dto.code.trim().toUpperCase();

    const existing = await this.roleRepo.findByCode(code);
    if (existing) {
      throw new DomainException(
        AuthErrorCodes.ROLE_ALREADY_EXISTS,
        `Role with code [${code}] already exists`,
      );
    }

    let permissionIds: string[] = [];
    if (dto.permissionIds && dto.permissionIds.length > 0) {
      const validPermissions = await this.permissionRepo.findByIds(
        dto.permissionIds,
      );
      permissionIds = validPermissions.map((p) => p.id);
    }

    const role: RoleData = {
      id: snowflake.nextId(),
      code,
      name: dto.name.trim(),
      description: dto.description?.trim() ?? null,
      isSystem: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    await this.roleRepo.save(role, permissionIds);

    return {
      id: role.id,
      code: role.code,
      name: role.name,
    };
  }
}
