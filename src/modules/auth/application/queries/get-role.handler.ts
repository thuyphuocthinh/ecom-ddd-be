import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { GetRoleQuery } from './get-role.query.js';
import {
  type IRoleRepository,
  ROLE_REPOSITORY,
  type RoleData,
} from '../../domain/repositories/role.repository.interface.js';
import { DomainException, AuthErrorCodes } from '@/core/index.js';

@QueryHandler(GetRoleQuery)
export class GetRoleHandler implements IQueryHandler<GetRoleQuery> {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepo: IRoleRepository,
  ) {}

  async execute(
    query: GetRoleQuery,
  ): Promise<RoleData & { permissionIds: string[] }> {
    const role = await this.roleRepo.findById(query.roleId);
    if (!role) {
      throw new DomainException(
        AuthErrorCodes.ROLE_NOT_FOUND,
        `Role with ID [${query.roleId}] was not found`,
      );
    }

    const permissionIds = await this.roleRepo.findRolePermissionIds(role.id);
    return {
      ...role,
      permissionIds,
    };
  }
}
