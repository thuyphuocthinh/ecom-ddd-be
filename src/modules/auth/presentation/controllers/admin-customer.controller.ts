import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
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
  ReinstateUserCommand,
  SuspendUserCommand,
} from '../../application/index.js';
import { AdminUserService } from '../../application/services/admin-user.service.js';
import {
  AdminListUsersQueryDto,
  AdminUserSummaryDto,
  AdminUserDetailDto,
} from '../dtos/admin-user.dto.js';

@ApiTags('Admin - Customers')
@ApiBearerAuth()
@Controller('admin/customers')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminCustomerController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly adminUserService: AdminUserService,
  ) {}

  @Get()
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

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get full detail of a customer' })
  @ApiParam({ name: 'id', description: 'Customer user id' })
  @ApiResponse({ status: 200, type: AdminUserDetailDto })
  @ApiResponse({ status: 404, description: 'Customer not found' })
  @RequirePermissions(Permission.USERS_READ)
  async getCustomerDetail(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminUserDetailDto> {
    return this.adminUserService.getUserDetail(id);
  }

  @Post(':id/suspend')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit({ limit: 30, window: buildTTL('MINUTE', 15), key: 'user' })
  @ApiOperation({ summary: 'Suspend a customer account' })
  @ApiParam({ name: 'id', description: 'Customer user id' })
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
  @ApiOperation({ summary: 'Reinstate a suspended customer account' })
  @ApiParam({ name: 'id', description: 'Customer user id' })
  @RequirePermissions(Permission.USERS_SUSPEND)
  async reinstate(
    @CurrentUser() admin: ICurrentUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.commandBus.execute(new ReinstateUserCommand(id, admin.id));
  }
}
