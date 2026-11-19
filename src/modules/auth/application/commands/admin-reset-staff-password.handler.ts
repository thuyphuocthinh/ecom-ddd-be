import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Logger } from '@nestjs/common';
import { CredentialProvider, UserRole } from '@prisma/client';
import {
  AuthDomainException,
  type ISessionRepository,
} from '../../domain/index.js';
import { AuthErrorCodes, UserErrorCodes, HashUtil } from '@/core/index.js';
import { PrismaService } from '@/core/infrastructure/database/prisma.service.js';
import { AdminResetStaffPasswordCommand } from './admin-reset-staff-password.command.js';

@CommandHandler(AdminResetStaffPasswordCommand)
export class AdminResetStaffPasswordHandler implements ICommandHandler<
  AdminResetStaffPasswordCommand,
  void
> {
  private readonly logger = new Logger(AdminResetStaffPasswordHandler.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject('ISessionRepository')
    private readonly sessionRepo: ISessionRepository,
  ) {}

  async execute(command: AdminResetStaffPasswordCommand): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: command.staffId },
      include: { credentials: true },
    });

    if (!user || user.role === UserRole.CUSTOMER) {
      throw new AuthDomainException(
        UserErrorCodes.USER_NOT_FOUND,
        'Không tìm thấy nhân viên hợp lệ để thực hiện reset mật khẩu',
      );
    }

    const emailCred = user.credentials.find(
      (c) => c.provider === CredentialProvider.EMAIL,
    );
    if (!emailCred) {
      throw new AuthDomainException(
        AuthErrorCodes.INVALID_CREDENTIALS,
        'Nhân viên chưa thiết lập đăng nhập bằng Email',
      );
    }

    // 1. Hash mật khẩu mới do Admin nhập
    const newHash = await HashUtil.hashPassword(command.newPassword);

    // 2. Cập nhật secret vào DB
    await this.prisma.userCredential.update({
      where: { id: emailCred.id },
      data: { secret: newHash },
    });

    // 3. Đăng xuất nhân viên khỏi toàn bộ thiết bị ngay lập tức
    await this.sessionRepo.revokeAllForUser(user.id, 'ADMIN', new Date());
    this.logger.log(
      `Admin [${command.adminId}] đã reset mật khẩu của nhân sự [${user.id}]`,
    );
  }
}
