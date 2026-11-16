import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { ListPermissionsQuery } from './list-permissions.query.js';
import {
  type IPermissionRepository,
  PERMISSION_REPOSITORY,
  type PermissionItem,
} from '../../domain/repositories/role.repository.interface.js';

@QueryHandler(ListPermissionsQuery)
export class ListPermissionsHandler implements IQueryHandler<ListPermissionsQuery> {
  constructor(
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepo: IPermissionRepository,
  ) {}

  async execute(): Promise<Record<string, PermissionItem[]>> {
    return this.permissionRepo.findGroupedByModule();
  }
}
