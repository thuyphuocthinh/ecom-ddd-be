import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CommandBus } from '@nestjs/cqrs';
import { UserRole } from '@prisma/client';
import type { ICurrentUser } from '@/core/index.js';
import { AdminStaffController } from './admin-staff.controller.js';
import { AdminUserService } from '../../application/services/admin-user.service.js';
import {
  ReinstateUserCommand,
  SuspendUserCommand,
  UpdateUserRoleCommand,
} from '../../application/index.js';

describe('AdminStaffController', () => {
  let controller: AdminStaffController;
  let commandBus: {
    execute: ReturnType<typeof vi.fn>;
  };
  let adminUserService: {
    listStaff: ReturnType<typeof vi.fn>;
    getStaffDetail: ReturnType<typeof vi.fn>;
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
      listStaff: vi.fn(),
      getStaffDetail: vi.fn(),
    };

    controller = new AdminStaffController(
      commandBus as unknown as CommandBus,
      adminUserService as unknown as AdminUserService,
    );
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
      const mockDetail = { id: 'staff_1', roleName: 'Quản trị viên Cấp cao' };
      adminUserService.getStaffDetail.mockResolvedValue(mockDetail);

      const res = await controller.getStaffDetail('staff_1');

      expect(adminUserService.getStaffDetail).toHaveBeenCalledWith('staff_1');
      expect(res).toBe(mockDetail);
    });
  });

  describe('updateStaffRole', () => {
    it('executes UpdateUserRoleCommand and returns staff detail', async () => {
      const mockDetail = { id: 'staff_1', roleName: 'Quản lý Vận hành' };
      commandBus.execute.mockResolvedValue(undefined);
      adminUserService.getStaffDetail.mockResolvedValue(mockDetail);

      const res = await controller.updateStaffRole(fakeAdmin, 'staff_1', {
        role: UserRole.OPS_MANAGER,
      });

      expect(commandBus.execute).toHaveBeenCalledWith(
        new UpdateUserRoleCommand('staff_1', UserRole.OPS_MANAGER, 'admin_1'),
      );
      expect(adminUserService.getStaffDetail).toHaveBeenCalledWith('staff_1');
      expect(res).toBe(mockDetail);
    });
  });

  describe('suspend', () => {
    it('executes SuspendUserCommand with target id and admin id', async () => {
      commandBus.execute.mockResolvedValue(undefined);

      await controller.suspend(fakeAdmin, 'staff_1');

      expect(commandBus.execute).toHaveBeenCalledWith(
        new SuspendUserCommand('staff_1', 'admin_1'),
      );
    });
  });

  describe('reinstate', () => {
    it('executes ReinstateUserCommand with target id and admin id', async () => {
      commandBus.execute.mockResolvedValue(undefined);

      await controller.reinstate(fakeAdmin, 'staff_1');

      expect(commandBus.execute).toHaveBeenCalledWith(
        new ReinstateUserCommand('staff_1', 'admin_1'),
      );
    });
  });
});
