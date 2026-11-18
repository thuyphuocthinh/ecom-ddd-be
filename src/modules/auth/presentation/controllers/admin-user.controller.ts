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
import { CommandBus, QueryBus } from '@nestjs/cqrs';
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
  ReinstateUserCommand,
  SuspendUserCommand,
  UpdateUserRoleCommand,
  GetAdminMeQuery,
} from '../../application/index.js';
import { AdminUserService } from '../../application/services/admin-user.service.js';
import {
  AdminListUsersQueryDto,
  AdminUpdateUserRoleDto,
  AdminUserDetailDto,
  AdminUserSummaryDto,
  AdminMeResponseDto,
  AdminStaffSummaryDto,
  AdminStaffDetailDto,
} from '../dtos/admin-user.dto.js';

@ApiTags('Admin - Users')
@ApiBearerAuth()
@Controller('admin/users')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminUserController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly adminUserService: AdminUserService,
  ) {}

  @Get('me')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Lấy hồ sơ quản trị viên hiện tại kèm vai trò và quyền hạt nhân',
  })
  @ApiResponse({
    status: 200,
    description: 'Hồ sơ quản trị viên kèm danh sách vai trò và quyền hạt nhân',
    type: AdminMeResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'Chưa xác thực hoặc token không hợp lệ',
  })
  async getMe(
    @CurrentUser() currentUser: ICurrentUser,
  ): Promise<AdminMeResponseDto> {
    return this.queryBus.execute(new GetAdminMeQuery(currentUser.id));
  }

  @Get('customers')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List customers only (role = CUSTOMER) with numbered pagination',
  })
  @ApiNumberedPageResponse(AdminUserSummaryDto)
  @RequirePermissions(Permission.USERS_READ)
  async listCustomers(
    @Query() query: AdminListUsersQueryDto,
  ): Promise<NumberedPage<AdminUserSummaryDto>> {
    return this.adminUserService.listCustomers(query);
  }

  @Get('staff')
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

  @Get('staff/:id')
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

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List all users across the platform with numbered pagination',
  })
  @ApiNumberedPageResponse(AdminUserSummaryDto)
  @RequirePermissions(Permission.USERS_READ)
  async list(
    @Query() query: AdminListUsersQueryDto,
  ): Promise<NumberedPage<AdminUserSummaryDto>> {
    return this.adminUserService.listUsers(query);
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get full detail of a user' })
  @ApiParam({ name: 'id', description: 'User id' })
  @ApiResponse({ status: 200, type: AdminUserDetailDto })
  @ApiResponse({ status: 404, description: 'User not found' })
  @RequirePermissions(Permission.USERS_READ)
  async get(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminUserDetailDto> {
    return this.adminUserService.getUserDetail(id);
  }

  @Patch(':id/role')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Make a customer an administrator',
    description:
      "Only promotes: `role: ADMIN` makes the user an administrator, and it takes effect at once (the access tokens the user already holds stop working with 401, and the next refresh brings a token with the new role; the user is not logged out). An administrator's role cannot be lowered through the API, so `role: CUSTOMER` is refused for an administrator and does nothing for a customer.",
  })
  @ApiParam({ name: 'id', description: 'User id' })
  @ApiResponse({ status: 200, type: AdminUserDetailDto })
  @ApiResponse({
    status: 403,
    description:
      'Lowering an administrator: AUTH-022 for oneself, AUTH-023 for another administrator',
  })
  @ApiResponse({ status: 404, description: 'User not found' })
  @RequirePermissions(Permission.USERS_ASSIGN_ROLE)
  async updateRole(
    @CurrentUser() admin: ICurrentUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AdminUpdateUserRoleDto,
  ): Promise<AdminUserDetailDto> {
    await this.commandBus.execute(
      new UpdateUserRoleCommand(id, body.role, admin.id),
    );
    return this.adminUserService.getUserDetail(id);
  }

  @Post(':id/suspend')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit({ limit: 30, window: buildTTL('MINUTE', 15), key: 'user' })
  @ApiOperation({
    summary: 'Suspend an account and end every session it has',
  })
  @ApiParam({ name: 'id', description: 'User id' })
  @ApiResponse({ status: 204, description: 'Suspended (or already was)' })
  @ApiResponse({
    status: 403,
    description: 'Not an admin, or the target is an admin',
  })
  @ApiResponse({ status: 401, description: 'Not logged in' })
  @ApiResponse({ status: 404, description: 'User not found' })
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
  @ApiOperation({ summary: 'Let a suspended account log in again' })
  @ApiParam({ name: 'id', description: 'User id' })
  @ApiResponse({ status: 204, description: 'Reinstated (or was active)' })
  @ApiResponse({ status: 401, description: 'Not logged in' })
  @ApiResponse({ status: 404, description: 'User not found' })
  @RequirePermissions(Permission.USERS_SUSPEND)
  async reinstate(
    @CurrentUser() admin: ICurrentUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.commandBus.execute(new ReinstateUserCommand(id, admin.id));
  }
}
