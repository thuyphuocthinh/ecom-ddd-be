import { Injectable } from '@nestjs/common';
import { UserRole, UserStatus } from '@prisma/client';
import {
  PrismaService,
  ROLE_PERMISSIONS_MAP,
  type Permission,
} from '@/core/index.js';
import type { INotificationRecipientPort } from '../../domain/index.js';

const ALL_USER_ROLES = new Set<string>(Object.values(UserRole));

@Injectable()
export class PrismaNotificationRecipientAdapter implements INotificationRecipientPort {
  constructor(private readonly prisma: PrismaService) {}

  async findActiveStaffIdsByPermission(
    permission: Permission,
  ): Promise<string[]> {
    // Khớp 100% logic PermissionsGuard: SUPER_ADMIN & ADMIN luôn có toàn quyền
    const matchingRoles = new Set<UserRole>([
      UserRole.SUPER_ADMIN,
      UserRole.ADMIN,
    ]);

    const permissionRow = await this.prisma.permission.findUnique({
      where: { code: permission },
      select: {
        roles: {
          select: {
            role: { select: { code: true } },
          },
        },
      },
    });

    if (permissionRow) {
      for (const rp of permissionRow.roles) {
        if (ALL_USER_ROLES.has(rp.role.code)) {
          matchingRoles.add(rp.role.code as UserRole);
        }
      }
    } else {
      // Fallback sang static matrix khi RBAC DB chưa được seed
      for (const [role, perms] of Object.entries(ROLE_PERMISSIONS_MAP)) {
        if (perms.includes(permission)) {
          matchingRoles.add(role as UserRole);
        }
      }
    }

    const users = await this.prisma.user.findMany({
      where: {
        status: UserStatus.ACTIVE,
        role: { in: [...matchingRoles] },
      },
      select: { id: true },
    });

    return users.map((u) => u.id);
  }

  async findOrderOwnerId(orderId: string): Promise<string | null> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { userId: true },
    });
    return order?.userId ?? null;
  }

  async listActiveCustomerIdsBatch(params: {
    afterUserId: string | null;
    limit: number;
  }): Promise<string[]> {
    const users = await this.prisma.user.findMany({
      where: {
        role: UserRole.CUSTOMER,
        status: UserStatus.ACTIVE,
        ...(params.afterUserId ? { id: { gt: params.afterUserId } } : {}),
      },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: params.limit,
    });
    return users.map((u) => u.id);
  }

  async claimInboxMessage(source: string, messageId: string): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<{ messageId: string }[]>`
      INSERT INTO "InboxMessage" ("source", "messageId")
      VALUES (${source}, ${messageId})
      ON CONFLICT ("source", "messageId") DO NOTHING
      RETURNING "messageId"`;
    return rows.length > 0;
  }

  async releaseInboxMessage(source: string, messageId: string): Promise<void> {
    await this.prisma.inboxMessage.deleteMany({
      where: { source, messageId },
    });
  }
}
