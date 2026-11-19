import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AdminStaffController } from './admin-staff.controller.js';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { UserRole } from '@prisma/client';

describe('AdminStaffController', () => {
  let controller: AdminStaffController;
  let commandBus: { execute: ReturnType<typeof vi.fn> };
  let adminUserService: { listStaff: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    commandBus = { execute: vi.fn() };
    adminUserService = { listStaff: vi.fn() };
    controller = new AdminStaffController(
      commandBus as any,
      adminUserService as any,
    );
  });

  it('POST /admin/staff -> dispatch AdminCreateStaffCommand và trả về { staff, temporaryPassword }', async () => {
    const mockOutput = {
      staff: {
        id: 's1',
        email: 's@ecom.vn',
        displayName: 'Staff One',
        role: UserRole.WAREHOUSE_STAFF,
      },
      temporaryPassword: 'RandomPassword123!',
    };
    commandBus.execute.mockResolvedValue(mockOutput);

    const body = {
      email: 's@ecom.vn',
      displayName: 'Staff One',
      role: UserRole.WAREHOUSE_STAFF,
    };

    const res = await controller.createStaff(body, { id: 'admin_1' } as any);
    expect(commandBus.execute).toHaveBeenCalled();
    expect(res).toEqual(mockOutput);
  });

  it('POST /admin/staff/:id/reset-password -> dispatch AdminResetStaffPasswordCommand và trả về message thành công', async () => {
    commandBus.execute.mockResolvedValue(undefined);

    const res = await controller.resetPassword(
      'staff_123',
      { newPassword: 'NewPassword123!' },
      { id: 'admin_1' } as any,
    );

    expect(commandBus.execute).toHaveBeenCalled();
    expect(res).toEqual({ message: 'Đặt lại mật khẩu nhân viên thành công' });
  });
});
