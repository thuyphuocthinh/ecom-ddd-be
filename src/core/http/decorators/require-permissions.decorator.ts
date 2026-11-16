import { SetMetadata } from '@nestjs/common';
import { Permission } from '../../domain/types/permissions.js';

export const PERMISSIONS_KEY = 'permissions';

/**
 * Decorates an endpoint handler or controller class to require specific permissions.
 * Evaluated by PermissionsGuard.
 */
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
