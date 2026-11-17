export interface RoleData {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PermissionItem {
  id: string;
  code: string;
  module: string;
  name: string;
  description: string | null;
}

export interface IRoleRepository {
  findById(id: string): Promise<RoleData | null>;
  findByCode(code: string): Promise<RoleData | null>;
  findAll(): Promise<
    Array<RoleData & { permissionsCount: number; usersCount: number }>
  >;
  save(role: RoleData, permissionIds: string[]): Promise<void>;
  update(
    roleId: string,
    data: { name?: string; description?: string | null },
  ): Promise<void>;
  updatePermissions(roleId: string, permissionIds: string[]): Promise<void>;
  delete(id: string): Promise<void>;
  countUsersAssigned(roleId: string): Promise<number>;
  findRolePermissionIds(roleId: string): Promise<string[]>;
  findRolesByUserId(userId: string): Promise<RoleData[]>;
}

export const ROLE_REPOSITORY = Symbol('ROLE_REPOSITORY');

export interface IPermissionRepository {
  findAll(): Promise<PermissionItem[]>;
  findPermissionsByRoleCode(roleCode: string): Promise<string[]>;
  findGroupedByModule(): Promise<Record<string, PermissionItem[]>>;
  findByIds(ids: string[]): Promise<PermissionItem[]>;
}

export const PERMISSION_REPOSITORY = Symbol('PERMISSION_REPOSITORY');
