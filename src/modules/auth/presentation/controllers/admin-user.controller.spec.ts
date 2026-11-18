import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { UserRole } from '@prisma/client';
import type { ICurrentUser } from '@/core/index.js';
import { AdminUserController } from './admin-user.controller.js';
import { AdminUserService } from '../../application/services/admin-user.service.js';
import {
  ReinstateUserCommand,
  SuspendUserCommand,
  UpdateUserRoleCommand,
  GetAdminMeQuery,
} from '../../application/index.js';

describe('AdminUserController', () => {
  let controller: AdminUserController;
  let commandBus: {
    execute: ReturnType<typeof vi.fn>;
  };
  let queryBus: {
    execute: ReturnType<typeof vi.fn>;
  };
  let adminUserService: {
    listUsers: ReturnType<typeof vi.fn>;
    getUserDetail: ReturnType<typeof vi.fn>;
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
    queryBus = {
      execute: vi.fn(),
    };
    adminUserService = {
      listUsers: vi.fn(),
      listCustomers: vi.fn(),
      listStaff: vi.fn(),
      getStaffDetail: vi.fn(),
      getUserDetail: vi.fn(),
    };

    controller = new AdminUserController(
      commandBus as unknown as CommandBus,
      queryBus as unknown as QueryBus,
      adminUserService as unknown as AdminUserService,
    );
  });

  describe('getMe', () => {
    it('executes GetAdminMeQuery with currentUser id', async () => {
      const mockAdminMe = {
        id: 'admin_1',
        email: 'admin@ecom.local',
        roles: [{ id: 'role-1', name: 'ADMIN' }],
        permissions: ['system:users:read'],
      };
      queryBus.execute.mockResolvedValue(mockAdminMe);

      const res = await controller.getMe(fakeAdmin);

      expect(queryBus.execute).toHaveBeenCalledWith(
        new GetAdminMeQuery('admin_1'),
      );
      expect(res).toBe(mockAdminMe);
    });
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

  describe('listCustomers', () => {
    it('delegates to adminUserService.listCustomers with query', async () => {
      const mockResult = { data: [], meta: {} };
      adminUserService.listCustomers.mockResolvedValue(mockResult);

      const query = { page: 1, limit: 10 };
      const res = await controller.listCustomers(query);

      expect(adminUserService.listCustomers).toHaveBeenCalledWith(query);
      expect(res).toBe(mockResult);
    });
  });

  describe('listStaff', () => {
    it('delegates to adminUserService.listStaff with query', async () => {
      const mockResult = { data: [], meta: {} };
      adminUserService.listStaff.mockResolvedValue(mockResult);

      const query = { page: 1, limit: 10 };
      const res = await controller.listStaff(query);

      expect(adminUserService.listStaff).toHaveBeenCalledWith(query);
      expect(res).toBe(mockResult);
    });
  });

  describe('getStaffDetail', () => {
    it('delegates to adminUserService.getStaffDetail with id', async () => {
      const mockStaff = { id: 'staff_1', name: 'Staff One' };
      adminUserService.getStaffDetail.mockResolvedValue(mockStaff);

      const res = await controller.getStaffDetail('staff_1');

      expect(adminUserService.getStaffDetail).toHaveBeenCalledWith('staff_1');
      expect(res).toBe(mockStaff);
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
    it('executes UpdateUserRoleCommand with id, role and admin id, then returns the fresh detail', async () => {
      const mockUpdated = { id: 'usr_123', role: UserRole.ADMIN };
      commandBus.execute.mockResolvedValue(undefined);
      adminUserService.getUserDetail.mockResolvedValue(mockUpdated);

      const res = await controller.updateRole(fakeAdmin, 'usr_123', {
        role: UserRole.ADMIN,
      });

      const [command] = commandBus.execute.mock.calls[0];
      expect(command).toBeInstanceOf(UpdateUserRoleCommand);
      expect(command).toMatchObject({
        userId: 'usr_123',
        role: UserRole.ADMIN,
        actorId: 'admin_1',
      });
      expect(adminUserService.getUserDetail).toHaveBeenCalledWith('usr_123');
      expect(res).toBe(mockUpdated);
    });

    it('does not read the detail when the command fails', async () => {
      commandBus.execute.mockRejectedValue(new Error('refused'));

      await expect(
        controller.updateRole(fakeAdmin, 'usr_123', {
          role: UserRole.CUSTOMER,
        }),
      ).rejects.toThrow('refused');
      expect(adminUserService.getUserDetail).not.toHaveBeenCalled();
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
