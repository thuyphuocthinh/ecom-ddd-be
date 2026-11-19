import { describe, it, expect } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import {
  AdminCreateStaffDto,
  AdminResetStaffPasswordDto,
} from './admin-staff.dto.js';

describe('AdminStaff DTOs Validation', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const parse = <T>(metatype: new () => T, body: Record<string, unknown>) =>
    pipe.transform(body, { type: 'body', metatype }) as Promise<T>;

  const expectRefused = async (promise: Promise<unknown>) => {
    await expect(promise).rejects.toMatchObject({ status: 400 });
  };

  describe('AdminCreateStaffDto', () => {
    it.each([
      UserRole.SUPER_ADMIN,
      UserRole.OPS_MANAGER,
      UserRole.CATALOG_MANAGER,
      UserRole.WAREHOUSE_STAFF,
      UserRole.ORDER_PROCESSOR,
      UserRole.MARKETING_STAFF,
      UserRole.CUSTOMER_SUPPORT,
    ])('chấp nhận vai trò nhân sự hợp lệ: %s', async (role) => {
      const valid = await parse(AdminCreateStaffDto, {
        email: 'staff@ecom.local',
        displayName: 'Nguyễn Văn Nhân Viên',
        role,
      });

      expect(valid.email).toBe('staff@ecom.local');
      expect(valid.displayName).toBe('Nguyễn Văn Nhân Viên');
      expect(valid.role).toBe(role);
    });

    it('từ chối vai trò CUSTOMER vì đây là tài khoản nhân viên nội bộ', async () => {
      await expectRefused(
        parse(AdminCreateStaffDto, {
          email: 'customer_fake@ecom.local',
          displayName: 'Khách hàng',
          role: UserRole.CUSTOMER,
        }),
      );
    });

    it('từ chối vai trò không tồn tại trong UserRole enum', async () => {
      await expectRefused(
        parse(AdminCreateStaffDto, {
          email: 'invalid_role@ecom.local',
          displayName: 'Invalid',
          role: 'NON_EXISTENT_ROLE',
        }),
      );
    });

    it('từ chối email sai định dạng', async () => {
      await expectRefused(
        parse(AdminCreateStaffDto, {
          email: 'not-an-email',
          displayName: 'Trần Kho',
          role: UserRole.WAREHOUSE_STAFF,
        }),
      );
    });

    it('từ chối displayName để trống', async () => {
      await expectRefused(
        parse(AdminCreateStaffDto, {
          email: 'valid@ecom.local',
          displayName: '',
          role: UserRole.CUSTOMER_SUPPORT,
        }),
      );
    });
  });

  describe('AdminResetStaffPasswordDto', () => {
    it('chấp nhận mật khẩu mới hợp lệ (từ 8 ký tự)', async () => {
      const dto = await parse(AdminResetStaffPasswordDto, {
        newPassword: 'SecurePassword123!',
      });
      expect(dto.newPassword).toBe('SecurePassword123!');
    });

    it('từ chối mật khẩu quá ngắn (< 8 ký tự)', async () => {
      await expectRefused(
        parse(AdminResetStaffPasswordDto, {
          newPassword: '123',
        }),
      );
    });

    it('từ chối mật khẩu để trống', async () => {
      await expectRefused(
        parse(AdminResetStaffPasswordDto, {
          newPassword: '',
        }),
      );
    });
  });
});
