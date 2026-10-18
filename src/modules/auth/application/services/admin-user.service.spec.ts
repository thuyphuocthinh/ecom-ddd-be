import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  CredentialProvider,
  OrderStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { PrismaService, UserErrorCodes, AuthErrorCodes } from '@/core/index.js';
import { AuthDomainException } from '../../domain/index.js';
import { UserDomainException } from '../../../users/domain/index.js';
import { AdminUserService } from './admin-user.service.js';

describe('AdminUserService', () => {
  let service: AdminUserService;
  let prisma: {
    user: {
      findMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    order: {
      aggregate: ReturnType<typeof vi.fn>;
    };
  };

  const fakeUserRow = {
    id: 'usr_123',
    displayName: 'Trần Văn B',
    avatarUrl: 'https://example.com/avatar.jpg',
    role: UserRole.CUSTOMER,
    status: UserStatus.ACTIVE,
    createdAt: new Date('2026-09-01T10:00:00Z'),
    updatedAt: new Date('2026-10-18T10:00:00Z'),
    credentials: [
      { provider: CredentialProvider.EMAIL, identifier: 'tranvanb@gmail.com' },
      { provider: CredentialProvider.PHONE, identifier: '0912345678' },
    ],
    addresses: [
      {
        id: 'addr_1',
        recipientName: 'Trần Văn B',
        phone: '0912345678',
        street: '456 Phố Huế',
        wardName: 'Phường Hàng Bài',
        provinceName: 'Hà Nội',
        isDefault: true,
      },
    ],
    orders: [
      {
        id: 'ord_1',
        total: 250000,
        status: OrderStatus.DELIVERED,
        createdAt: new Date('2026-10-10T12:00:00Z'),
      },
    ],
    sessions: [
      {
        id: 'sess_1',
        userAgent: 'Chrome on macOS',
        ipAddress: '1.2.3.4',
        createdAt: new Date('2026-10-18T08:00:00Z'),
        expiresAt: new Date('2026-10-25T08:00:00Z'),
      },
    ],
    _count: {
      orders: 3,
    },
  };

  beforeEach(() => {
    prisma = {
      user: {
        findMany: vi.fn(),
        count: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      order: {
        aggregate: vi.fn(),
      },
    };

    service = new AdminUserService(prisma as unknown as PrismaService);
  });

  describe('listUsers', () => {
    it('returns numbered paginated users list with orderCount and credentials', async () => {
      prisma.user.findMany.mockResolvedValue([fakeUserRow]);
      prisma.user.count.mockResolvedValue(1);

      const result = await service.listUsers({ page: 1, limit: 10 });

      expect(result.data).toHaveLength(1);
      const user = result.data[0];
      expect(user.id).toBe('usr_123');
      expect(user.name).toBe('Trần Văn B');
      expect(user.email).toBe('tranvanb@gmail.com');
      expect(user.phone).toBe('0912345678');
      expect(user.orderCount).toBe(3);
      expect(user.role).toBe(UserRole.CUSTOMER);
      expect(user.status).toBe(UserStatus.ACTIVE);

      expect(result.meta).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasMore: false,
        totalCapped: false,
      });

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 0,
          take: 10,
          orderBy: { createdAt: 'desc' },
        }),
      );
    });

    it('filters by role, status, and search query q', async () => {
      prisma.user.findMany.mockResolvedValue([]);
      prisma.user.count.mockResolvedValue(0);

      await service.listUsers({
        page: 2,
        limit: 20,
        role: UserRole.CUSTOMER,
        status: UserStatus.ACTIVE,
        q: 'Trần',
      });

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 20,
          take: 20,
          where: {
            role: UserRole.CUSTOMER,
            status: UserStatus.ACTIVE,
            OR: [
              { id: { contains: 'Trần', mode: 'insensitive' } },
              { displayName: { contains: 'Trần', mode: 'insensitive' } },
              {
                credentials: {
                  some: {
                    identifier: { contains: 'Trần', mode: 'insensitive' },
                  },
                },
              },
            ],
          },
        }),
      );
    });
  });

  describe('getUserDetail', () => {
    it('returns full user details, addresses, recent orders, and totalSpent', async () => {
      prisma.user.findUnique.mockResolvedValue(fakeUserRow);
      prisma.order.aggregate.mockResolvedValue({
        _sum: { total: 750000 },
      });

      const detail = await service.getUserDetail('usr_123');

      expect(detail.id).toBe('usr_123');
      expect(detail.email).toBe('tranvanb@gmail.com');
      expect(detail.phone).toBe('0912345678');
      expect(detail.totalSpent).toBe(750000);
      expect(typeof detail.totalSpent).toBe('number');
      expect(detail.addresses).toHaveLength(1);
      expect(detail.recentOrders).toHaveLength(1);
      expect(detail.recentOrders[0].total).toBe(250000);
      expect(typeof detail.recentOrders[0].total).toBe('number');
      expect(detail.sessions).toHaveLength(1);
    });

    it('throws UserDomainException when user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.getUserDetail('unknown')).rejects.toMatchObject({
        code: UserErrorCodes.USER_NOT_FOUND.code,
      });
    });
  });

  describe('updateUserRole', () => {
    it('updates role successfully when valid', async () => {
      prisma.user.findUnique
        .mockResolvedValueOnce({ id: 'usr_target', role: UserRole.CUSTOMER })
        .mockResolvedValueOnce(fakeUserRow);
      prisma.order.aggregate.mockResolvedValue({ _sum: { total: 0 } });
      prisma.user.update.mockResolvedValue({});

      await service.updateUserRole('usr_target', UserRole.ADMIN, 'usr_admin');

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'usr_target' },
        data: { role: UserRole.ADMIN },
      });
    });

    it('throws AuthDomainException when an admin attempts to demote themselves', async () => {
      await expect(
        service.updateUserRole('usr_admin', UserRole.CUSTOMER, 'usr_admin'),
      ).rejects.toMatchObject({
        code: AuthErrorCodes.CANNOT_DEMOTE_SELF.code,
      });
    });

    it('throws UserDomainException when user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.updateUserRole('usr_missing', UserRole.ADMIN, 'usr_admin'),
      ).rejects.toMatchObject({
        code: UserErrorCodes.USER_NOT_FOUND.code,
      });
    });
  });
});
