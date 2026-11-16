import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { DomainException, AuthErrorCodes } from '../../index.js';
import { PERMISSIONS_KEY } from '../decorators/require-permissions.decorator.js';
import { Permission } from '../../domain/types/permissions.js';
import { AuthenticatedRequest } from '../interfaces/authenticated-request.interface.js';
import { RolePermissionCacheService } from '../../infrastructure/redis/role-permission-cache.service.js';

/**
 * Checks that the authenticated user possesses all required permissions.
 * Must be executed AFTER JwtAuthGuard (which sets request.user).
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rolePermissionCache: RolePermissionCacheService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredPermissions = this.reflector.getAllAndOverride<Permission[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;

    if (!user || !user.role) {
      throw new DomainException(
        AuthErrorCodes.UNAUTHORIZED_ACCESS,
        'User not found in request context',
      );
    }

    // Super Admin & Admin bypass all permission checks
    if (user.role === UserRole.SUPER_ADMIN || user.role === UserRole.ADMIN) {
      return true;
    }

    const userPermissions = await this.rolePermissionCache.getPermissions(
      user.role,
    );

    const hasAll = requiredPermissions.every((perm) =>
      userPermissions.has(perm),
    );

    if (!hasAll) {
      throw new DomainException(
        AuthErrorCodes.FORBIDDEN_RESOURCE,
        'You do not have permission to perform this action',
      );
    }

    return true;
  }
}
