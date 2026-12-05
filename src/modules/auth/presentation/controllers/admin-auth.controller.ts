import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  AdminLoginDto,
  AdminAuthResponseDto,
  RefreshTokenDto,
  LogoutDto,
  ChangePasswordDto,
} from '../dtos/index.js';
import {
  AdminLoginCommand,
  RefreshTokenCommand,
  LogoutCommand,
  ChangePasswordCommand,
} from '../../application/index.js';
import {
  JwtAuthGuard,
  CurrentUser,
  ClientInfo,
  RateLimit,
  RequireTurnstile,
  buildTTL,
} from '@/core/index.js';
import type { ICurrentUser, IClientInfo } from '@/core/index.js';

@ApiTags('Admin - Authentication')
@Controller('admin/auth')
export class AdminAuthController {
  constructor(private readonly commandBus: CommandBus) {}

  @Post('login')
  @RequireTurnstile({ action: 'admin_login' })
  @RateLimit({ limit: 5, window: buildTTL('MINUTE', 15) })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Login to Backoffice Admin Portal (Staff & Admin accounts only)',
    description:
      'Verifies credentials and ensures the account has administrative privileges before issuing session tokens.',
  })
  @ApiResponse({ status: HttpStatus.OK, type: AdminAuthResponseDto })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Account does not have administrative privileges',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Invalid email or password',
  })
  async login(
    @Body() dto: AdminLoginDto,
    @ClientInfo() client: IClientInfo,
  ): Promise<AdminAuthResponseDto> {
    return this.commandBus.execute(
      new AdminLoginCommand(dto.email, dto.password, client),
    );
  }

  @Post('refresh')
  @RateLimit({ limit: 30, window: buildTTL('MINUTE', 1) })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Refresh admin access token' })
  @ApiResponse({ status: HttpStatus.OK, type: AdminAuthResponseDto })
  async refresh(
    @Body() dto: RefreshTokenDto,
    @ClientInfo() client: IClientInfo,
  ): Promise<AdminAuthResponseDto> {
    return this.commandBus.execute(
      new RefreshTokenCommand(dto.refreshToken, client.ip),
    );
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @RateLimit({ limit: 10, window: buildTTL('MINUTE', 1), key: 'user' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Logout and invalidate current admin session' })
  @ApiResponse({ status: HttpStatus.NO_CONTENT })
  async logout(
    @CurrentUser() user: ICurrentUser,
    @Body() _dto: LogoutDto,
  ): Promise<void> {
    await this.commandBus.execute(new LogoutCommand(user.sid, user.id));
  }

  @Post('change-password')
  @UseGuards(JwtAuthGuard)
  @RateLimit({ limit: 5, window: buildTTL('MINUTE', 15), key: 'user' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Change password for logged-in admin / staff account',
    description:
      'Requires current password. Automatically revokes sessions on other devices while preserving current session.',
  })
  @ApiResponse({ status: HttpStatus.NO_CONTENT })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description:
      'Mật khẩu hiện tại không đúng hoặc mật khẩu mới quá yếu / trùng mật khẩu cũ',
  })
  async changePassword(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: ChangePasswordDto,
  ): Promise<void> {
    await this.commandBus.execute(
      new ChangePasswordCommand(
        user.id,
        user.sid,
        dto.currentPassword,
        dto.newPassword,
      ),
    );
  }
}
