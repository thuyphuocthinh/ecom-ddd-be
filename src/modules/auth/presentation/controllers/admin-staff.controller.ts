import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  Permission,
  RateLimit,
  buildTTL,
  CurrentUser,
  ApiNumberedPageResponse,
  type ICurrentUser,
  type NumberedPage,
} from '@/core/index.js';
import {
  AdminCreateStaffCommand,
  AdminResetStaffPasswordCommand,
  ReinstateUserCommand,
  SuspendUserCommand,
  UpdateUserRoleCommand,
} from '../../application/index.js';
import { AdminUserService } from '../../application/services/admin-user.service.js';
import {
  AdminListUsersQueryDto,
  AdminUpdateUserRoleDto,
  AdminStaffSummaryDto,
  AdminStaffDetailDto,
} from '../dtos/admin-user.dto.js';
import {
  AdminCreateStaffDto,
  AdminCreateStaffResponseDto,
  AdminResetStaffPasswordDto,
  AdminResetStaffPasswordResponseDto,
} from '../dtos/admin-staff.dto.js';

@ApiTags('Admin - Staff')
@ApiBearerAuth()
@Controller('admin/staff')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminStaffController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly adminUserService: AdminUserService,
  ) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List internal staff and admin accounts (excluding CUSTOMER)',
  })
  @ApiNumberedPageResponse(AdminStaffSummaryDto)
  @RequirePermissions(Permission.ROLES_READ)
  async listStaff(
    @Query() query: AdminListUsersQueryDto,
  ): Promise<NumberedPage<AdminStaffSummaryDto>> {
    return this.adminUserService.listStaff(query);
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get full detail of an internal staff member' })
  @ApiParam({ name: 'id', description: 'Staff user id' })
  @ApiResponse({ status: 200, type: AdminStaffDetailDto })
  @ApiResponse({ status: 404, description: 'Staff member not found' })
  @RequirePermissions(Permission.ROLES_READ)
  async getStaffDetail(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminStaffDetailDto> {
    return this.adminUserService.getStaffDetail(id);
  }

  @Patch(':id/role')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update staff member role' })
  @ApiParam({ name: 'id', description: 'Staff user id' })
  @ApiResponse({ status: 200, type: AdminStaffDetailDto })
  @RequirePermissions(Permission.USERS_ASSIGN_ROLE)
  async updateStaffRole(
    @CurrentUser() admin: ICurrentUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AdminUpdateUserRoleDto,
  ): Promise<AdminStaffDetailDto> {
    await this.commandBus.execute(
      new UpdateUserRoleCommand(id, body.role, admin.id),
    );
    return this.adminUserService.getStaffDetail(id);
  }

  @Post(':id/suspend')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit({ limit: 30, window: buildTTL('MINUTE', 15), key: 'user' })
  @ApiOperation({ summary: 'Suspend a staff member account' })
  @ApiParam({ name: 'id', description: 'Staff user id' })
  @RequirePermissions(Permission.USERS_SUSPEND)
  async suspend(
    @CurrentUser() admin: ICurrentUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.commandBus.execute(new SuspendUserCommand(id, admin.id));
  }

  @Post(':id/reinstate')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit({ limit: 30, window: buildTTL('MINUTE', 15), key: 'user' })
  @ApiOperation({ summary: 'Reinstate a suspended staff member account' })
  @ApiParam({ name: 'id', description: 'Staff user id' })
  @RequirePermissions(Permission.USERS_SUSPEND)
  async reinstate(
    @CurrentUser() admin: ICurrentUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.commandBus.execute(new ReinstateUserCommand(id, admin.id));
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Tạo tài khoản nhân viên mới (Hệ thống tự sinh mật khẩu tạm)',
  })
  @ApiResponse({ status: 201, type: AdminCreateStaffResponseDto })
  @RequirePermissions(Permission.USERS_ASSIGN_ROLE)
  async createStaff(
    @Body() body: AdminCreateStaffDto,
    @CurrentUser() admin: ICurrentUser,
  ): Promise<AdminCreateStaffResponseDto> {
    const result = await this.commandBus.execute(
      new AdminCreateStaffCommand(
        body.email,
        body.displayName,
        body.role,
        admin.id,
      ),
    );
    return result;
  }

  @Post(':id/reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Admin đặt lại mật khẩu cho nhân viên (Revoke toàn bộ phiên đăng nhập)',
  })
  @ApiParam({ name: 'id', description: 'Staff user id' })
  @ApiResponse({ status: 200, type: AdminResetStaffPasswordResponseDto })
  @RequirePermissions(Permission.USERS_ASSIGN_ROLE)
  async resetPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AdminResetStaffPasswordDto,
    @CurrentUser() admin: ICurrentUser,
  ): Promise<AdminResetStaffPasswordResponseDto> {
    await this.commandBus.execute(
      new AdminResetStaffPasswordCommand(id, body.newPassword, admin.id),
    );
    return { message: 'Đặt lại mật khẩu nhân viên thành công' };
  }
}
