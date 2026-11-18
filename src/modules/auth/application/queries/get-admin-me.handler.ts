import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject, Logger } from '@nestjs/common';
import { GetAdminMeQuery } from './get-admin-me.query.js';
import { AdminMeResponseDto } from '../../presentation/dtos/admin-user.dto.js';
import type { IUserRepository } from '../../../users/domain/index.js';
import {
  type IRoleRepository,
  ROLE_REPOSITORY,
} from '../../domain/repositories/role.repository.interface.js';
import { RolePermissionCacheService } from '@/core/infrastructure/redis/role-permission-cache.service.js';
import {
  DomainException,
  UserErrorCodes,
  AuthErrorCodes,
} from '@/core/index.js';

@QueryHandler(GetAdminMeQuery)
export class GetAdminMeHandler implements IQueryHandler<GetAdminMeQuery> {
  private readonly logger = new Logger(GetAdminMeHandler.name);

  constructor(
    @Inject('IUserRepository')
    private readonly userRepo: IUserRepository,
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepo: IRoleRepository,
    private readonly rolePermissionCache: RolePermissionCacheService,
  ) {}

  async execute(query: GetAdminMeQuery): Promise<AdminMeResponseDto> {
    this.logger.debug(`Executing GetAdminMeQuery for user: ${query.userId}`);

    // 1. Fetch user profile
    const user = await this.userRepo.findById(query.userId);
    if (!user) {
      throw new DomainException(
        UserErrorCodes.USER_NOT_FOUND,
        `User with ID [${query.userId}] not found`,
      );
    }

    // 2. Fetch assigned roles (N-N user_roles with legacy fallback)
    let roles = await this.roleRepo.findRolesByUserId(query.userId);
    if (roles.length === 0 && user.role) {
      const fallback = await this.roleRepo.findByCode(user.role);
      if (fallback) {
        roles = [fallback];
      }
    }

    // 3. Reject regular customer accounts from accessing admin portal
    const isCustomerOnly =
      (roles.length === 0 && user.role === 'CUSTOMER') ||
      (roles.length === 1 && roles[0].code === 'CUSTOMER');
    if (isCustomerOnly || (roles.length === 0 && !user.role)) {
      throw new DomainException(
        AuthErrorCodes.FORBIDDEN_RESOURCE,
        'Access denied: account does not have administrative privileges',
      );
    }

    // 4. Aggregate permissions across all roles via tiered cache
    const permissionSets = await Promise.all(
      roles.map((r) => this.rolePermissionCache.getPermissions(r.code)),
    );
    const combinedPermissions = new Set<string>();
    for (const pSet of permissionSets) {
      for (const perm of pSet) {
        combinedPermissions.add(perm);
      }
    }

    return {
      id: user.id,
      email: user.email ?? '',
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      roles: roles.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
      })),
      permissions: Array.from(combinedPermissions).sort(),
    };
  }
}
