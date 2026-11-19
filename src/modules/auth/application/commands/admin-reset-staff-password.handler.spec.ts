import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UserRole, CredentialProvider } from '@prisma/client';
import { AdminResetStaffPasswordHandler } from './admin-reset-staff-password.handler.js';
import { AdminResetStaffPasswordCommand } from './admin-reset-staff-password.command.js';
import {
  DomainException,
  AuthErrorCodes,
  UserErrorCodes,
} from '@/core/index.js';

describe('AdminResetStaffPasswordHandler', () => {
  let handler: AdminResetStaffPasswordHandler;
  let prisma: {
    user: { findUnique: ReturnType<typeof vi.fn> };
    userCredential: { update: ReturnType<typeof vi.fn> };
  };
  let sessionRepo: {
    revokeAllForUser: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    prisma = {
      user: { findUnique: vi.fn() },
      userCredential: { update: vi.fn() },
    };
    sessionRepo = {
      revokeAllForUser: vi.fn().mockResolvedValue(undefined),
    };
    handler = new AdminResetStaffPasswordHandler(
      prisma as any,
      sessionRepo as any,
    );
  });

  it('reset mật khẩu thành công: hash pass mới, update credential và revoke toàn bộ session cũ', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'staff_1',
      displayName: 'Thủ kho A',
      role: UserRole.WAREHOUSE_STAFF,
      status: 'ACTIVE',
      credentials: [
        {
          id: 'cred_email_1',
          provider: CredentialProvider.EMAIL,
          identifier: 'thukho@ecom.vn',
        },
      ],
    });
    prisma.userCredential.update.mockResolvedValue({ id: 'cred_email_1' });

    const cmd = new AdminResetStaffPasswordCommand(
      'staff_1',
      'SuperNewSecurePassword123!',
      'admin_root_id',
    );

    await handler.execute(cmd);

    expect(prisma.userCredential.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'cred_email_1' },
        data: expect.objectContaining({
          secret: expect.any(String),
        }),
      }),
    );
    expect(sessionRepo.revokeAllForUser).toHaveBeenCalledWith(
      'staff_1',
      'ADMIN',
      expect.any(Date),
    );
  });

  it('báo lỗi USER_NOT_FOUND khi staffId không tồn tại', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    const cmd = new AdminResetStaffPasswordCommand(
      'non_existent_id',
      'Password123!',
      'admin_root_id',
    );

    await expect(handler.execute(cmd)).rejects.toThrowError(
      expect.objectContaining({ code: UserErrorCodes.USER_NOT_FOUND.code }),
    );
    expect(sessionRepo.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('từ chối khi mục tiêu là CUSTOMER (chỉ cho phép reset nhân viên nội bộ)', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'cust_1',
      role: UserRole.CUSTOMER,
      status: 'ACTIVE',
      credentials: [],
    });

    const cmd = new AdminResetStaffPasswordCommand(
      'cust_1',
      'Password123!',
      'admin_root_id',
    );

    await expect(handler.execute(cmd)).rejects.toThrowError(DomainException);
    expect(prisma.userCredential.update).not.toHaveBeenCalled();
  });
});
