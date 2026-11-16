import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/core/index.js';
import type {
  IPermissionRepository,
  PermissionItem,
} from '../../../domain/repositories/role.repository.interface.js';

@Injectable()
export class PrismaPermissionRepository implements IPermissionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<PermissionItem[]> {
    const rows = await this.prisma.permission.findMany({
      orderBy: [{ module: 'asc' }, { code: 'asc' }],
    });
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      module: r.module,
      name: r.name,
      description: r.description,
    }));
  }

  async findPermissionsByRoleCode(roleCode: string): Promise<string[]> {
    const role = await this.prisma.role.findUnique({
      where: { code: roleCode },
      include: {
        permissions: {
          include: {
            permission: true,
          },
        },
      },
    });

    if (!role) {
      return [];
    }

    return role.permissions.map((rp) => rp.permission.code);
  }

  async findGroupedByModule(): Promise<Record<string, PermissionItem[]>> {
    const permissions = await this.findAll();
    const grouped: Record<string, PermissionItem[]> = {};

    for (const perm of permissions) {
      if (!grouped[perm.module]) {
        grouped[perm.module] = [];
      }
      grouped[perm.module].push(perm);
    }

    return grouped;
  }

  async findByIds(ids: string[]): Promise<PermissionItem[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.permission.findMany({
      where: { id: { in: ids } },
    });
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      module: r.module,
      name: r.name,
      description: r.description,
    }));
  }
}
