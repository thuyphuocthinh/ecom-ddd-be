import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UserRole, CredentialProvider } from '@prisma/client';
import { AdminCreateStaffHandler } from './admin-create-staff.handler.js';
import { AdminCreateStaffCommand } from './admin-create-staff.command.js';
import {
  DomainException,
  AuthErrorCodes,
  UserErrorCodes,
} from '@/core/index.js';

describe('AdminCreateStaffHandler', () => {
  let handler: AdminCreateStaffHandler;
  let prisma: {
    user: { create: ReturnType<typeof vi.fn> };
    userCredential: {
      findUnique: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let adminUserService: {
    getStaffSummaryById: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    prisma = {
      user: { create: vi.fn() },
      userCredential: { findUnique: vi.fn(), create: vi.fn() },
      $transaction: vi
        .fn()
        .mockImplementation(async (callback) => callback(prisma)),
    };
    adminUserService = {
      getStaffSummaryById: vi.fn(),
    };
    handler = new AdminCreateStaffHandler(
      prisma as any,
      adminUserService as any,
    );
  });

  it('tạo nhân viên thành công: sinh mật khẩu ngẫu nhiên, hash argon2, lưu user & credential', async () => {
    prisma.userCredential.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({
      id: 'staff_new_1',
      displayName: 'Trần Văn Kho',
      role: UserRole.WAREHOUSE_STAFF,
      status: 'ACTIVE',
    });
    prisma.userCredential.create.mockResolvedValue({ id: 'cred_1' });
    adminUserService.getStaffSummaryById.mockResolvedValue({
      id: 'staff_new_1',
      name: 'Trần Văn Kho',
      displayName: 'Trần Văn Kho',
      email: 'staff1@ecom.vn',
      phone: '',
      role: UserRole.WAREHOUSE_STAFF,
      roleName: 'Thủ kho',
      status: 'ACTIVE',
    });

    const cmd = new AdminCreateStaffCommand(
      'staff1@ecom.vn',
      'Trần Văn Kho',
      UserRole.WAREHOUSE_STAFF,
      'admin_root_id',
    );

    const result = await handler.execute(cmd);

    expect(prisma.userCredential.findUnique).toHaveBeenCalledWith({
      where: {
        provider_identifier: {
          provider: CredentialProvider.EMAIL,
          identifier: 'staff1@ecom.vn',
        },
      },
    });
    expect(result.temporaryPassword).toBeDefined();
    expect(result.temporaryPassword.length).toBeGreaterThanOrEqual(16);
    expect(result.staff.role).toBe(UserRole.WAREHOUSE_STAFF);
    expect(result.staff.displayName).toBe('Trần Văn Kho');
  });

  it('báo lỗi EMAIL_ALREADY_EXISTS khi email nhân viên đã có người sử dụng', async () => {
    prisma.userCredential.findUnique.mockResolvedValue({
      id: 'cred_existing',
      identifier: 'staff1@ecom.vn',
    });

    const cmd = new AdminCreateStaffCommand(
      'staff1@ecom.vn',
      'Trần Văn Kho',
      UserRole.WAREHOUSE_STAFF,
      'admin_root_id',
    );

    await expect(handler.execute(cmd)).rejects.toThrowError(
      expect.objectContaining({
        code: UserErrorCodes.EMAIL_ALREADY_EXISTS.code,
      }),
    );
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('từ chối khi role được truyền là CUSTOMER', async () => {
    const cmd = new AdminCreateStaffCommand(
      'customer@ecom.vn',
      'Khách',
      UserRole.CUSTOMER,
      'admin_root_id',
    );

    await expect(handler.execute(cmd)).rejects.toThrowError(DomainException);
    expect(prisma.userCredential.findUnique).not.toHaveBeenCalled();
  });
});
