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
import { UserRole } from '@prisma/client';
import {
  JwtAuthGuard,
  RolesGuard,
  Roles,
  RateLimit,
  buildTTL,
  CurrentUser,
  type ICurrentUser,
  type PagedResult,
} from '@/core/index.js';
import {
  ReinstateUserCommand,
  SuspendUserCommand,
} from '../../application/index.js';
import { AdminUserService } from '../../application/services/admin-user.service.js';
import {
  AdminListUsersQueryDto,
  AdminUpdateUserRoleDto,
  AdminUserDetailDto,
  AdminUserSummaryDto,
} from '../dtos/admin-user.dto.js';

@ApiTags('Admin - Users')
@ApiBearerAuth()
@Controller('admin/users')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminUserController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly adminUserService: AdminUserService,
  ) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List all users across the platform with numbered pagination',
  })
  @ApiResponse({ status: 200, type: [AdminUserSummaryDto] })
  async list(
    @Query() query: AdminListUsersQueryDto,
  ): Promise<PagedResult<AdminUserSummaryDto>> {
    return this.adminUserService.listUsers(query);
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get full detail of a user' })
  @ApiParam({ name: 'id', description: 'User id' })
  @ApiResponse({ status: 200, type: AdminUserDetailDto })
  @ApiResponse({ status: 404, description: 'User not found' })
  async get(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminUserDetailDto> {
    return this.adminUserService.getUserDetail(id);
  }

  @Patch(':id/role')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update user role (ADMIN / CUSTOMER)' })
  @ApiParam({ name: 'id', description: 'User id' })
  @ApiResponse({ status: 200, type: AdminUserDetailDto })
  @ApiResponse({ status: 403, description: 'Cannot demote self from ADMIN' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async updateRole(
    @CurrentUser() admin: ICurrentUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AdminUpdateUserRoleDto,
  ): Promise<AdminUserDetailDto> {
    return this.adminUserService.updateUserRole(id, body.role, admin.id);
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
  async reinstate(
    @CurrentUser() admin: ICurrentUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.commandBus.execute(new ReinstateUserCommand(id, admin.id));
  }
}
