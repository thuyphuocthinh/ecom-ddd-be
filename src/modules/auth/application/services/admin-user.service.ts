import { Injectable } from '@nestjs/common';
import {
  Prisma,
  UserRole,
  CredentialProvider,
  OrderStatus,
} from '@prisma/client';
import {
  PrismaService,
  toAdminPage,
  parseNumberedPagination,
  UserErrorCodes,
  AuthErrorCodes,
  type PagedResult,
} from '@/core/index.js';
import { AuthDomainException } from '../../domain/index.js';
import { UserDomainException } from '../../../users/domain/index.js';
import {
  AdminListUsersQueryDto,
  AdminUserAddressDto,
  AdminUserDetailDto,
  AdminUserRecentOrderDto,
  AdminUserSessionDto,
  AdminUserSummaryDto,
} from '../../presentation/dtos/admin-user.dto.js';

@Injectable()
export class AdminUserService {
  constructor(private readonly prisma: PrismaService) {}

  async listUsers(
    query: AdminListUsersQueryDto,
  ): Promise<PagedResult<AdminUserSummaryDto>> {
    const { page, limit, skip } = parseNumberedPagination(query);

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
        orderBy: { createdAt: 'desc' },
        include: {
          credentials: {
            select: {
              provider: true,
              identifier: true,
            },
          },
          _count: {
            select: {
              orders: true,
            },
          },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    const data: AdminUserSummaryDto[] = users.map((u) => {
      const emailCred = u.credentials.find(
        (c) => c.provider === CredentialProvider.EMAIL,
      );
      const phoneCred = u.credentials.find(
        (c) => c.provider === CredentialProvider.PHONE,
      );

      return {
        id: u.id,
        name: u.displayName || emailCred?.identifier || 'Người dùng',
        displayName: u.displayName,
        email: emailCred?.identifier || '',
        phone: phoneCred?.identifier || '',
        role: u.role,
        status: u.status,
        orderCount: u._count.orders,
        createdAt: u.createdAt.toISOString(),
        updatedAt: u.updatedAt.toISOString(),
      };
    });

    return toAdminPage(data, {
      page,
      limit,
      total,
    });
  }

  async getUserDetail(id: string): Promise<AdminUserDetailDto> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: {
        credentials: {
          select: {
            provider: true,
            identifier: true,
          },
        },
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
    });

    if (!user) {
      throw new UserDomainException(
        UserErrorCodes.USER_NOT_FOUND,
        `User ${id} not found`,
      );
    }

    const emailCred = user.credentials.find(
      (c) => c.provider === CredentialProvider.EMAIL,
    );
    const phoneCred = user.credentials.find(
      (c) => c.provider === CredentialProvider.PHONE,
    );

    const totalSpentResult = await this.prisma.order.aggregate({
      where: {
        userId: id,
        status: {
          in: [
            OrderStatus.CONFIRMED,
            OrderStatus.SHIPPING,
            OrderStatus.DELIVERED,
          ],
        },
      },
      _sum: {
        total: true,
      },
    });
    const totalSpent = Number(totalSpentResult._sum.total || 0);

    const addresses: AdminUserAddressDto[] = (user.addresses || []).map(
      (a) => ({
        id: a.id,
        recipientName: a.recipientName,
        phone: a.phone,
        street: a.street,
        wardName: a.wardName,
        provinceName: a.provinceName,
        isDefault: a.isDefault,
      }),
    );

    const recentOrders: AdminUserRecentOrderDto[] = (user.orders || []).map(
      (o) => ({
        id: o.id,
        shortCode: o.id.slice(0, 8),
        total: Number(o.total),
        status: o.status,
        createdAt: o.createdAt.toISOString(),
      }),
    );

    const sessions: AdminUserSessionDto[] = (user.sessions || []).map((s) => ({
      id: s.id,
      userAgent: s.deviceName,
      ipAddress: s.ipAddress,
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
    }));

    return {
      id: user.id,
      name: user.displayName || emailCred?.identifier || 'Người dùng',
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      email: emailCred?.identifier || '',
      phone: phoneCred?.identifier || '',
      role: user.role,
      status: user.status,
      orderCount: user._count.orders,
      totalSpent,
      addresses,
      recentOrders,
      sessions,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }

  async updateUserRole(
    id: string,
    newRole: UserRole,
    currentAdminId: string,
  ): Promise<AdminUserDetailDto> {
    if (id === currentAdminId && newRole !== UserRole.ADMIN) {
      throw new AuthDomainException(
        AuthErrorCodes.CANNOT_DEMOTE_SELF,
        'You cannot demote yourself from the ADMIN role',
      );
    }

    const existing = await this.prisma.user.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new UserDomainException(
        UserErrorCodes.USER_NOT_FOUND,
        `User ${id} not found`,
      );
    }

    await this.prisma.user.update({
      where: { id },
      data: { role: newRole },
    });

    return this.getUserDetail(id);
  }
}
