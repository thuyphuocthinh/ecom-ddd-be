import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { ListRolesQuery } from './list-roles.query.js';
import {
  type IRoleRepository,
  ROLE_REPOSITORY,
  type RoleData,
} from '../../domain/repositories/role.repository.interface.js';

@QueryHandler(ListRolesQuery)
export class ListRolesHandler implements IQueryHandler<ListRolesQuery> {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepo: IRoleRepository,
  ) {}

  async execute(): Promise<
    Array<RoleData & { permissionsCount: number; usersCount: number }>
  > {
    return this.roleRepo.findAll();
  }
}
