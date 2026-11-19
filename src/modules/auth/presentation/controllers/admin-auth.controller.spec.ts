import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CommandBus } from '@nestjs/cqrs';
import { AdminAuthController } from './admin-auth.controller.js';
import {
  AdminLoginDto,
  RefreshTokenDto,
  ChangePasswordDto,
} from '../dtos/index.js';
import {
  AdminLoginCommand,
  RefreshTokenCommand,
  LogoutCommand,
  ChangePasswordCommand,
} from '../../application/index.js';
import type { IClientInfo, ICurrentUser } from '@/core/index.js';

describe('AdminAuthController', () => {
  let controller: AdminAuthController;
  let commandBus: { execute: ReturnType<typeof vi.fn> };

  const clientInfo: IClientInfo = {
    ip: '127.0.0.1',
    userAgent: 'vitest',
  };

  const currentUser: ICurrentUser = {
    id: 'admin-1',
    role: 'SUPER_ADMIN',
    ver: 1,
    sid: 'session-123',
  };

  beforeEach(() => {
    commandBus = { execute: vi.fn() };
    controller = new AdminAuthController(commandBus as unknown as CommandBus);
  });

  it('dispatches AdminLoginCommand on POST /admin/auth/login', async () => {
    const dto: AdminLoginDto = {
      email: 'admin@ecom.local',
      password: 'password123',
    };
    commandBus.execute.mockResolvedValue({
      accessToken: 'token-xyz',
      refreshToken: 'rt-xyz',
    });

    const res = await controller.login(dto, clientInfo);

    expect(commandBus.execute).toHaveBeenCalledWith(
      expect.any(AdminLoginCommand),
    );
    expect(res).toEqual({
      accessToken: 'token-xyz',
      refreshToken: 'rt-xyz',
    });
  });

  it('dispatches RefreshTokenCommand on POST /admin/auth/refresh', async () => {
    const dto: RefreshTokenDto = {
      refreshToken: 'valid-refresh-token',
    };
    commandBus.execute.mockResolvedValue({
      accessToken: 'new-token',
      refreshToken: 'new-rt',
    });

    const res = await controller.refresh(dto, clientInfo);

    expect(commandBus.execute).toHaveBeenCalledWith(
      expect.any(RefreshTokenCommand),
    );
    expect(res).toEqual({
      accessToken: 'new-token',
      refreshToken: 'new-rt',
    });
  });

  it('dispatches LogoutCommand on POST /admin/auth/logout', async () => {
    commandBus.execute.mockResolvedValue(undefined);

    await controller.logout(currentUser, {});

    expect(commandBus.execute).toHaveBeenCalledWith(expect.any(LogoutCommand));
  });

  it('dispatches ChangePasswordCommand on POST /admin/auth/change-password', async () => {
    const dto: ChangePasswordDto = {
      currentPassword: 'old-password-123',
      newPassword: 'new-password-456@XYZ',
    };
    commandBus.execute.mockResolvedValue(undefined);

    await controller.changePassword(currentUser, dto);

    expect(commandBus.execute).toHaveBeenCalledWith(
      new ChangePasswordCommand(
        currentUser.id,
        currentUser.sid,
        dto.currentPassword,
        dto.newPassword,
      ),
    );
  });
});
