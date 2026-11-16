import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  Permission,
} from '@/core/index.js';
import { CreateRoleDto, UpdateRoleDto } from '../dtos/admin-role.dto.js';
import {
  ListPermissionsQuery,
  ListRolesQuery,
  GetRoleQuery,
  CreateRoleCommand,
  UpdateRoleCommand,
  DeleteRoleCommand,
} from '../../application/index.js';

@ApiTags('Admin - Roles & Permissions')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminRoleController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Get('permissions')
  @RequirePermissions(Permission.ROLES_READ)
  @ApiOperation({ summary: 'Lấy cây danh mục quyền phân nhóm theo module' })
  async listPermissions() {
    return this.queryBus.execute(new ListPermissionsQuery());
  }

  @Get('roles')
  @RequirePermissions(Permission.ROLES_READ)
  @ApiOperation({ summary: 'Lấy danh sách các vai trò kèm thống kê' })
  async listRoles() {
    return this.queryBus.execute(new ListRolesQuery());
  }

  @Get('roles/:id')
  @RequirePermissions(Permission.ROLES_READ)
  @ApiOperation({ summary: 'Xem chi tiết vai trò và danh sách quyền được gán' })
  async getRole(@Param('id') id: string) {
    return this.queryBus.execute(new GetRoleQuery(id));
  }

  @Post('roles')
  @RequirePermissions(Permission.ROLES_WRITE)
  @ApiOperation({ summary: 'Tạo vai trò tùy biến mới' })
  async createRole(@Body() dto: CreateRoleDto) {
    return this.commandBus.execute(new CreateRoleCommand(dto));
  }

  @Put('roles/:id')
  @RequirePermissions(Permission.ROLES_WRITE)
  @ApiOperation({
    summary: 'Cập nhật thông tin và danh sách quyền của vai trò',
  })
  async updateRole(@Param('id') id: string, @Body() dto: UpdateRoleDto) {
    return this.commandBus.execute(new UpdateRoleCommand(id, dto));
  }

  @Delete('roles/:id')
  @RequirePermissions(Permission.ROLES_WRITE)
  @ApiOperation({ summary: 'Xóa vai trò tùy biến' })
  async deleteRole(@Param('id') id: string) {
    return this.commandBus.execute(new DeleteRoleCommand(id));
  }
}
