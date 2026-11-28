import type { Permission } from '@/core/index.js';

export const MCP_USER_PERMISSION_PORT = Symbol('MCP_USER_PERMISSION_PORT');

export interface IMcpUserPermissionPort {
  hasAllPermissions(
    userId: string,
    requiredPermissions: readonly Permission[],
  ): Promise<boolean>;

  getGrantedOpsScopes(userId: string): Promise<string[]>;
}
