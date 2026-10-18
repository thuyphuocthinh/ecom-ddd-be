import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CommandBus } from '@nestjs/cqrs';
import { UserRole } from '@prisma/client';
import type { ICurrentUser } from '@/core/index.js';
import { AdminUserController } from './admin-user.controller.js';
import { AdminUserService } from '../../application/services/admin-user.service.js';
import {
  ReinstateUserCommand,
  SuspendUserCommand,
} from '../../application/index.js';

describe('AdminUserController', () => {
  let controller: AdminUserController;
  let commandBus: {
    execute: ReturnType<typeof vi.fn>;
  };
  let adminUserService: {
    listUsers: ReturnType<typeof vi.fn>;
    getUserDetail: ReturnType<typeof vi.fn>;
    updateUserRole: ReturnType<typeof vi.fn>;
  };

  const fakeAdmin: ICurrentUser = {
    id: 'admin_1',
    role: UserRole.ADMIN,
    ver: 1,
    sid: 'sess_1',
  };

  beforeEach(() => {
    commandBus = {
      execute: vi.fn(),
    };
    adminUserService = {
      listUsers: vi.fn(),
      getUserDetail: vi.fn(),
      updateUserRole: vi.fn(),
    };

    controller = new AdminUserController(
      commandBus as unknown as CommandBus,
      adminUserService as unknown as AdminUserService,
    );
  });

  describe('list', () => {
    it('delegates to adminUserService.listUsers with query', async () => {
      const mockResult = {
        data: [],
        meta: {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 1,
          hasMore: false,
          totalCapped: false,
        },
      };
      adminUserService.listUsers.mockResolvedValue(mockResult);

      const query = { page: 1, limit: 10, role: UserRole.CUSTOMER };
      const res = await controller.list(query);

      expect(adminUserService.listUsers).toHaveBeenCalledWith(query);
      expect(res).toBe(mockResult);
    });
  });

  describe('get', () => {
    it('delegates to adminUserService.getUserDetail with id', async () => {
      const mockUser = { id: 'usr_123', name: 'User 123' };
      adminUserService.getUserDetail.mockResolvedValue(mockUser);

      const res = await controller.get('usr_123');

      expect(adminUserService.getUserDetail).toHaveBeenCalledWith('usr_123');
      expect(res).toBe(mockUser);
    });
  });

  describe('updateRole', () => {
    it('delegates to adminUserService.updateUserRole with id, role, and current admin id', async () => {
      const mockUpdated = { id: 'usr_123', role: UserRole.ADMIN };
      adminUserService.updateUserRole.mockResolvedValue(mockUpdated);

      const res = await controller.updateRole(fakeAdmin, 'usr_123', {
        role: UserRole.ADMIN,
      });

      expect(adminUserService.updateUserRole).toHaveBeenCalledWith(
        'usr_123',
        UserRole.ADMIN,
        'admin_1',
      );
      expect(res).toBe(mockUpdated);
    });
  });

  describe('suspend', () => {
    it('executes SuspendUserCommand with target id and admin id', async () => {
      commandBus.execute.mockResolvedValue(undefined);

      await controller.suspend(fakeAdmin, 'usr_123');

      expect(commandBus.execute).toHaveBeenCalledWith(
        expect.any(SuspendUserCommand),
      );
    });
  });

  describe('reinstate', () => {
    it('executes ReinstateUserCommand with target id and admin id', async () => {
      commandBus.execute.mockResolvedValue(undefined);

      await controller.reinstate(fakeAdmin, 'usr_123');

      expect(commandBus.execute).toHaveBeenCalledWith(
        expect.any(ReinstateUserCommand),
      );
    });
  });
});
