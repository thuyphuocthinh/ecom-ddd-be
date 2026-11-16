import { Injectable, Inject, Logger } from '@nestjs/common';
import { TieredCacheService } from './tiered-cache.service.js';
import { CACHE, TTL } from './cache.constants.js';
import {
  type IPermissionRepository,
  PERMISSION_REPOSITORY,
} from '../../../modules/auth/domain/repositories/role.repository.interface.js';

@Injectable()
export class RolePermissionCacheService {
  private readonly logger = new Logger(RolePermissionCacheService.name);

  constructor(
    private readonly tieredCache: TieredCacheService,
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissionRepo: IPermissionRepository,
  ) {}

  /**
   * Retrieves permissions of a role via TieredCacheService (L1 RAM LRU + L2 Redis)
   * with SingleFlight stampede coalescing on miss.
   */
  async getPermissions(roleCode: string): Promise<ReadonlySet<string>> {
    const key = CACHE.AUTH.KEYS.ROLE_PERMISSIONS(roleCode);

    const perms = await this.tieredCache.getOrSet<string[]>(
      key,
      async () => {
        this.logger.debug(
          `Cache miss for role permissions: [${roleCode}]. Fetching from DB...`,
        );
        return this.permissionRepo.findPermissionsByRoleCode(roleCode);
      },
      {
        l1TtlMs: 60_000, // L1 RAM: 60s (< 0.005ms access)
        l2TtlSec: TTL.LONG, // L2 Redis: 24h
      },
    );

    return new Set(perms || []);
  }

  /**
   * Evicts tiered cache (L1 + L2) for the given role code.
   */
  async evictRole(roleCode: string): Promise<void> {
    const key = CACHE.AUTH.KEYS.ROLE_PERMISSIONS(roleCode);
    await this.tieredCache.delete(key);
    this.logger.log(`Evicted tiered permission cache for role [${roleCode}]`);
  }
}
