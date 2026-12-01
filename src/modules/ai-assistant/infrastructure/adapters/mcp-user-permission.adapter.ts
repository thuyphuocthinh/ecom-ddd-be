import { Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { UserRole } from '@prisma/client';
import { RolePermissionCacheService, type Permission } from '@/core/index.js';
import { GetMeQuery } from '../../../users/application/index.js';
import type { User } from '../../../users/domain/index.js';
import type { IMcpUserPermissionPort } from '../../application/ports/mcp-user-permission.port.js';
import {
  OPS_DOMAIN_REQUIRED_PERMISSIONS,
  OPS_OPTIONAL_WRITE_PERMISSIONS,
} from '../../domain/types/ai-assistant.types.js';

type ResolvedPermissions = 'ALL' | ReadonlySet<string> | null;

@Injectable()
export class McpUserPermissionAdapter implements IMcpUserPermissionPort {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly rolePermissionCache: RolePermissionCacheService,
  ) {}

  async hasAllPermissions(
    userId: string,
    requiredPermissions: readonly Permission[],
  ): Promise<boolean> {
    const resolved = await this.resolvePermissions(userId);
    if (resolved === null) return false;
    if (resolved === 'ALL') return true;
    return requiredPermissions.every((perm) => resolved.has(perm));
  }

  async getGrantedOpsScopes(userId: string): Promise<string[]> {
    const resolved = await this.resolvePermissions(userId);
    if (resolved === null) return [];

    const readEntries = Object.values(OPS_DOMAIN_REQUIRED_PERMISSIONS);
    const allEntries = [...readEntries, ...OPS_OPTIONAL_WRITE_PERMISSIONS];
    if (resolved === 'ALL') {
      return allEntries.map((entry) => entry.scope);
    }

    return allEntries
      .filter((entry) => entry.permissions.every((perm) => resolved.has(perm)))
      .map((entry) => entry.scope);
  }

  private async resolvePermissions(
    userId: string,
  ): Promise<ResolvedPermissions> {
    let user: User | null;
    try {
      user = await this.queryBus.execute<GetMeQuery, User | null>(
        new GetMeQuery(userId),
      );
    } catch {
      return null;
    }

    if (!user || !user.isActive) return null;
    if (user.role === UserRole.SUPER_ADMIN || user.role === UserRole.ADMIN) {
      return 'ALL';
    }
    return this.rolePermissionCache.getPermissions(user.role);
  }
}
