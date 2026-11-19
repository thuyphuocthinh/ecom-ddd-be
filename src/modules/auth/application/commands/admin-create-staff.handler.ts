import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Logger } from '@nestjs/common';
import { CredentialProvider, UserRole, UserStatus } from '@prisma/client';
import crypto from 'node:crypto';
import { AuthDomainException } from '../../domain/index.js';
import { AuthErrorCodes, UserErrorCodes, HashUtil } from '@/core/index.js';
import { PrismaService } from '@/core/infrastructure/database/prisma.service.js';
import { AdminUserService } from '../services/admin-user.service.js';
import type { AdminStaffSummary } from '../admin-user.types.js';
import { AdminCreateStaffCommand } from './admin-create-staff.command.js';

@CommandHandler(AdminCreateStaffCommand)
export class AdminCreateStaffHandler implements ICommandHandler<
  AdminCreateStaffCommand,
  { staff: AdminStaffSummary; temporaryPassword: string }
> {
  private readonly logger = new Logger(AdminCreateStaffHandler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly adminUserService: AdminUserService,
  ) {}

  async execute(
    command: AdminCreateStaffCommand,
  ): Promise<{ staff: AdminStaffSummary; temporaryPassword: string }> {
    if (command.role === UserRole.CUSTOMER) {
      throw new AuthDomainException(
        AuthErrorCodes.INVALID_CREDENTIALS,
        'Không thể tạo nhân sự với vai trò CUSTOMER',
      );
    }

    const email = command.email.trim().toLowerCase();

    // 1. Kiểm tra email đã có người dùng chưa
    const existing = await this.prisma.userCredential.findUnique({
      where: {
        provider_identifier: {
          provider: CredentialProvider.EMAIL,
          identifier: email,
        },
      },
    });
    if (existing) {
      throw new AuthDomainException(
        UserErrorCodes.EMAIL_ALREADY_EXISTS,
        'Email này đã được sử dụng trong hệ thống',
      );
    }

    // 2. Tự động sinh mật khẩu ngẫu nhiên an toàn (16 ký tự)
    const temporaryPassword = this.generateRandomPassword();
    const passwordHash = await HashUtil.hashPassword(temporaryPassword);

    const userId = crypto.randomUUID();
    const credId = crypto.randomUUID();

    // 3. Khởi tạo tài khoản nhân viên (ACTIVE ngay lập tức)
    await this.prisma.$transaction(async (tx) => {
      await tx.user.create({
        data: {
          id: userId,
          displayName: command.displayName,
          role: command.role,
          status: UserStatus.ACTIVE,
        },
      });

      await tx.userCredential.create({
        data: {
          id: credId,
          userId,
          provider: CredentialProvider.EMAIL,
          identifier: email,
          secret: passwordHash,
        },
      });
    });

    this.logger.log(
      `Admin [${command.adminId}] đã tạo tài khoản nhân sự mới [${userId}] (${email}) với vai trò ${command.role}`,
    );

    const staff = await this.adminUserService.getStaffSummaryById(userId);
    return { staff, temporaryPassword };
  }

  private generateRandomPassword(): string {
    const chars =
      'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%^&*';
    const bytes = crypto.randomBytes(16);
    let pass = '';
    for (let i = 0; i < 16; i++) {
      pass += chars[bytes[i] % chars.length];
    }
    return pass;
  }
}
