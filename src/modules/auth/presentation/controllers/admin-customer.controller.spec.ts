import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CommandBus } from '@nestjs/cqrs';
import { UserRole } from '@prisma/client';
import type { ICurrentUser } from '@/core/index.js';
import { AdminCustomerController } from './admin-customer.controller.js';
import { AdminUserService } from '../../application/services/admin-user.service.js';
import {
  ReinstateUserCommand,
  SuspendUserCommand,
} from '../../application/index.js';

describe('AdminCustomerController', () => {
  let controller: AdminCustomerController;
  let commandBus: {
    execute: ReturnType<typeof vi.fn>;
  };
  let adminUserService: {
    listCustomers: ReturnType<typeof vi.fn>;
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
    adminUserService = {
      listCustomers: vi.fn(),
      getUserDetail: vi.fn(),
    };

    controller = new AdminCustomerController(
      commandBus as unknown as CommandBus,
      adminUserService as unknown as AdminUserService,
    );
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

  describe('getCustomerDetail', () => {
    it('delegates to adminUserService.getUserDetail with id', async () => {
      const mockDetail = { id: 'cust_1', email: 'cust@ecom.local' };
      adminUserService.getUserDetail.mockResolvedValue(mockDetail);

      const res = await controller.getCustomerDetail('cust_1');

      expect(adminUserService.getUserDetail).toHaveBeenCalledWith('cust_1');
      expect(res).toBe(mockDetail);
    });
  });

  describe('suspend', () => {
    it('executes SuspendUserCommand with target id and admin id', async () => {
      commandBus.execute.mockResolvedValue(undefined);

      await controller.suspend(fakeAdmin, 'cust_1');

      expect(commandBus.execute).toHaveBeenCalledWith(
        new SuspendUserCommand('cust_1', 'admin_1'),
      );
    });
  });

  describe('reinstate', () => {
    it('executes ReinstateUserCommand with target id and admin id', async () => {
      commandBus.execute.mockResolvedValue(undefined);

      await controller.reinstate(fakeAdmin, 'cust_1');

      expect(commandBus.execute).toHaveBeenCalledWith(
        new ReinstateUserCommand('cust_1', 'admin_1'),
      );
    });
  });
});
