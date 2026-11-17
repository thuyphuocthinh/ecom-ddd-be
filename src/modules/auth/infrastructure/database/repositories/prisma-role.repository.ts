import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/core/index.js';
import type {
  IRoleRepository,
  RoleData,
} from '../../../domain/repositories/role.repository.interface.js';

@Injectable()
export class PrismaRoleRepository implements IRoleRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<RoleData | null> {
    const row = await this.prisma.role.findUnique({ where: { id } });
    if (!row) return null;
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      description: row.description,
      isSystem: row.isSystem,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async findByCode(code: string): Promise<RoleData | null> {
    const row = await this.prisma.role.findUnique({ where: { code } });
    if (!row) return null;
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      description: row.description,
      isSystem: row.isSystem,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async findAll(): Promise<
    Array<RoleData & { permissionsCount: number; usersCount: number }>
  > {
    const rows = await this.prisma.role.findMany({
      include: {
        _count: {
          select: {
            permissions: true,
            userRoles: true,
          },
        },
      },
      orderBy: [{ isSystem: 'desc' }, { code: 'asc' }],
    });

    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      isSystem: r.isSystem,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      permissionsCount: r._count.permissions,
      usersCount: r._count.userRoles,
    }));
  }

  async save(role: RoleData, permissionIds: string[]): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.role.create({
        data: {
          id: role.id,
          code: role.code,
          name: role.name,
          description: role.description,
          isSystem: role.isSystem,
          createdAt: role.createdAt,
          updatedAt: role.updatedAt,
        },
      });

      if (permissionIds.length > 0) {
        await tx.rolePermission.createMany({
          data: permissionIds.map((pId) => ({
            roleId: role.id,
            permissionId: pId,
          })),
          skipDuplicates: true,
        });
      }
    });
  }

  async update(
    roleId: string,
    data: { name?: string; description?: string | null },
  ): Promise<void> {
    await this.prisma.role.update({
      where: { id: roleId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined
          ? { description: data.description }
          : {}),
      },
    });
  }

  async updatePermissions(
    roleId: string,
    permissionIds: string[],
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({
        where: { roleId },
      });

      if (permissionIds.length > 0) {
        await tx.rolePermission.createMany({
          data: permissionIds.map((pId) => ({
            roleId,
            permissionId: pId,
          })),
          skipDuplicates: true,
        });
      }
    });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.role.delete({ where: { id } });
  }

  async countUsersAssigned(roleId: string): Promise<number> {
    return this.prisma.userRoleAssignment.count({ where: { roleId } });
  }

  async findRolePermissionIds(roleId: string): Promise<string[]> {
    const rows = await this.prisma.rolePermission.findMany({
      where: { roleId },
      select: { permissionId: true },
    });
    return rows.map((r) => r.permissionId);
  }

  async findRolesByUserId(userId: string): Promise<RoleData[]> {
    const rows = await this.prisma.userRoleAssignment.findMany({
      where: { userId },
      include: { role: true },
    });
    return rows.map((r) => ({
      id: r.role.id,
      code: r.role.code,
      name: r.role.name,
      description: r.role.description,
      isSystem: r.role.isSystem,
      createdAt: r.role.createdAt,
      updatedAt: r.role.updatedAt,
    }));
  }
}
