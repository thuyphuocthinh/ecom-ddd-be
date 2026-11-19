import { Injectable } from '@nestjs/common';
import {
  Prisma,
  CredentialProvider,
  OrderStatus,
  UserRole,
} from '@prisma/client';
import {
  PrismaService,
  parseDefensivePagination,
  toCappedNumberedPage,
  toUserId,
  UserErrorCodes,
  type NumberedPage,
} from '@/core/index.js';
import { UserDomainException } from '../../../users/domain/index.js';
import type {
  AdminUserAddress,
  AdminUserDetail,
  AdminUserFilter,
  AdminUserRecentOrder,
  AdminUserSession,
  AdminUserSummary,
  AdminStaffSummary,
  AdminStaffDetail,
} from '../admin-user.types.js';

export const ROLE_NAMES: Record<UserRole, string> = {
  SUPER_ADMIN: 'Quản trị viên Cấp cao',
  ADMIN: 'Quản trị viên (Legacy)',
  OPS_MANAGER: 'Quản lý Vận hành',
  CATALOG_MANAGER: 'Quản lý Catalog',
  WAREHOUSE_STAFF: 'Thủ kho',
  ORDER_PROCESSOR: 'Nhân viên Xử lý đơn',
  MARKETING_STAFF: 'Nhân viên Marketing',
  CUSTOMER_SUPPORT: 'Chăm sóc Khách hàng',
  CUSTOMER: 'Khách hàng',
};

/** Shown when the user has no display name and no email to show instead */
const DEFAULT_USER_NAME = 'Người dùng';

/** The email and phone a user registered with. */
const CREDENTIAL_IDENTIFIERS = {
  select: {
    provider: true,
    identifier: true,
  },
} satisfies { select: Prisma.UserCredentialSelect };

type CredentialIdentifier = {
  provider: CredentialProvider;
  identifier: string;
};

/** Only orders that went through count as money spent. */
const SPENT_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.CONFIRMED,
  OrderStatus.SHIPPING,
  OrderStatus.DELIVERED,
];

@Injectable()
export class AdminUserService {
  constructor(private readonly prisma: PrismaService) {}

  async listUsers(
    query: AdminUserFilter,
  ): Promise<NumberedPage<AdminUserSummary>> {
    // 1. Parse & chặn trần Deep Offset tự động bằng tiện ích dùng chung
    const { page, limit, skip } = parseDefensivePagination(query);

    const where: Prisma.UserWhereInput = {};

    if (query.role) {
      where.role = query.role;
    }

    if (query.status) {
      where.status = query.status;
    }

    if (query.q) {
      const search = query.q.trim();
      where.OR = [
        { id: { contains: search, mode: 'insensitive' } },
        { displayName: { contains: search, mode: 'insensitive' } },
        {
          credentials: {
            some: { identifier: { contains: search, mode: 'insensitive' } },
          },
        },
      ];
    }

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: limit,
        // Tie-breaker bắt buộc: Đảm bảo thứ tự dòng tất định 100%, không bị đảo dòng
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          credentials: CREDENTIAL_IDENTIFIERS,
          _count: {
            select: {
              orders: true,
            },
          },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    const data: AdminUserSummary[] = users.map((u) => {
      const { email, phone } = this.contactOf(u.credentials);

      return {
        id: toUserId(u.id),
        name: this.nameOf(u.displayName, email),
        displayName: u.displayName,
        email,
        phone,
        role: u.role,
        status: u.status,
        orderCount: u._count.orders,
        createdAt: u.createdAt.toISOString(),
        updatedAt: u.updatedAt.toISOString(),
      };
    });

    // 2. Đóng gói trang kết quả kèm trần Capped Count tự động bằng tiện ích dùng chung
    return toCappedNumberedPage(data, { page, limit, total });
  }

  async listCustomers(
    query: AdminUserFilter,
  ): Promise<NumberedPage<AdminUserSummary>> {
    return this.listUsers({ ...query, role: UserRole.CUSTOMER });
  }

  async listStaff(
    query: AdminUserFilter,
  ): Promise<NumberedPage<AdminStaffSummary>> {
    const { page, limit, skip } = parseDefensivePagination(query);

    const where: Prisma.UserWhereInput = {
      role:
        query.role && query.role !== UserRole.CUSTOMER
          ? query.role
          : { not: UserRole.CUSTOMER },
    };

    if (query.status) {
      where.status = query.status;
    }

    if (query.q) {
      const search = query.q.trim();
      where.AND = [
        {
          OR: [
            { id: { contains: search, mode: 'insensitive' } },
            { displayName: { contains: search, mode: 'insensitive' } },
            {
              credentials: {
                some: { identifier: { contains: search, mode: 'insensitive' } },
              },
            },
          ],
        },
      ];
    }

    const [staffList, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          credentials: CREDENTIAL_IDENTIFIERS,
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    const data: AdminStaffSummary[] = staffList.map((u) => {
      const { email, phone } = this.contactOf(u.credentials);
      return {
        id: toUserId(u.id),
        name: this.nameOf(u.displayName, email),
        displayName: u.displayName,
        email,
        phone,
        role: u.role,
        roleName: ROLE_NAMES[u.role] || u.role,
        status: u.status,
        createdAt: u.createdAt.toISOString(),
        updatedAt: u.updatedAt.toISOString(),
      };
    });

    return toCappedNumberedPage(data, { page, limit, total });
  }

  async getStaffDetail(id: string): Promise<AdminStaffDetail> {
    const userId = toUserId(id);

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        credentials: CREDENTIAL_IDENTIFIERS,
        userRoles: {
          include: {
            role: {
              include: {
                permissions: {
                  include: {
                    permission: true,
                  },
                },
              },
            },
          },
        },
        sessions: {
          where: {
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
    });

    if (!user) {
      throw new UserDomainException(
        UserErrorCodes.USER_NOT_FOUND,
        `User ${id} not found`,
      );
    }

    if (user.role === UserRole.CUSTOMER && user.userRoles.length === 0) {
      throw new UserDomainException(
        UserErrorCodes.USER_NOT_FOUND,
        `Staff ${id} not found`,
      );
    }

    const { email, phone } = this.contactOf(user.credentials);

    let roles = user.userRoles.map((ur) => ({
      id: ur.role.id,
      code: ur.role.code,
      name: ur.role.name,
      permissions: ur.role.permissions.map((p) => p.permission.code),
    }));

    if (roles.length === 0 && user.role) {
      const legacyRole = await this.prisma.role.findUnique({
        where: { code: user.role },
        include: {
          permissions: {
            include: {
              permission: true,
            },
          },
        },
      });
      if (legacyRole) {
        roles = [
          {
            id: legacyRole.id,
            code: legacyRole.code,
            name: legacyRole.name,
            permissions: legacyRole.permissions.map((p) => p.permission.code),
          },
        ];
      }
    }

    const permissionSet = new Set<string>();
    for (const r of roles) {
      for (const p of r.permissions) {
        permissionSet.add(p);
      }
    }

    return {
      id: toUserId(user.id),
      name: this.nameOf(user.displayName, email),
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      email,
      phone,
      role: user.role,
      roleName: ROLE_NAMES[user.role] || user.role,
      status: user.status,
      roles: roles.map((r) => ({ id: r.id, code: r.code, name: r.name })),
      permissions: Array.from(permissionSet).sort(),
      sessions: user.sessions.map((s) => ({
        id: s.id,
        userAgent: s.deviceName,
        ipAddress: s.ipAddress,
        createdAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
      })),
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }

  async getStaffSummaryById(id: string): Promise<AdminStaffSummary> {
    const detail = await this.getStaffDetail(id);
    return {
      id: detail.id,
      name: detail.name,
      displayName: detail.displayName,
      email: detail.email,
      phone: detail.phone,
      role: detail.role,
      roleName: detail.roleName,
      status: detail.status,
      createdAt: detail.createdAt,
      updatedAt: detail.updatedAt,
    };
  }

  async getUserDetail(id: string): Promise<AdminUserDetail> {
    const userId = toUserId(id);

    const [user, totalSpentResult] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        include: {
          credentials: CREDENTIAL_IDENTIFIERS,
          addresses: {
            orderBy: { isDefault: 'desc' },
          },
          orders: {
            take: 5,
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              total: true,
              status: true,
              createdAt: true,
            },
          },
          sessions: {
            where: {
              revokedAt: null,
              expiresAt: { gt: new Date() },
            },
            orderBy: { createdAt: 'desc' },
            take: 5,
          },
          _count: {
            select: {
              orders: true,
            },
          },
        },
      }),
      this.prisma.order.aggregate({
        where: { userId, status: { in: SPENT_ORDER_STATUSES } },
        _sum: {
          total: true,
        },
      }),
    ]);

    if (!user) {
      throw new UserDomainException(
        UserErrorCodes.USER_NOT_FOUND,
        `User ${userId} not found`,
      );
    }

    const { email, phone } = this.contactOf(user.credentials);

    const addresses: AdminUserAddress[] = user.addresses.map((a) => ({
      id: a.id,
      recipientName: a.recipientName,
      phone: a.phone,
      street: a.street,
      wardName: a.wardName,
      provinceName: a.provinceName,
      isDefault: a.isDefault,
    }));

    const recentOrders: AdminUserRecentOrder[] = user.orders.map((o) => ({
      id: o.id,
      shortCode: o.id.slice(0, 8),
      total: Number(o.total),
      status: o.status,
      createdAt: o.createdAt.toISOString(),
    }));

    const sessions: AdminUserSession[] = user.sessions.map((s) => ({
      id: s.id,
      userAgent: s.deviceName,
      ipAddress: s.ipAddress,
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
    }));

    return {
      id: userId,
      name: this.nameOf(user.displayName, email),
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      email,
      phone,
      role: user.role,
      status: user.status,
      orderCount: user._count.orders,
      totalSpent: Number(totalSpentResult._sum.total || 0),
      addresses,
      recentOrders,
      sessions,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }

  private contactOf(credentials: CredentialIdentifier[]): {
    email: string;
    phone: string;
  } {
    const identifierOf = (provider: CredentialProvider): string =>
      credentials.find((c) => c.provider === provider)?.identifier || '';

    return {
      email: identifierOf(CredentialProvider.EMAIL),
      phone: identifierOf(CredentialProvider.PHONE),
    };
  }

  private nameOf(displayName: string | null, email: string): string {
    return displayName || email || DEFAULT_USER_NAME;
  }
}
