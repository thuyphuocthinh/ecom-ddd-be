import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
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
  ApiNumberedPageResponse,
  Idempotent,
  type NumberedPage,
} from '@/core/index.js';
import { AdminVoucherService } from '../../application/services/admin-voucher.service.js';
import {
  AdminCreateVoucherDto,
  AdminListVouchersQueryDto,
  AdminUpdateVoucherDto,
  AdminUpdateVoucherStatusDto,
  AdminVoucherKpisDto,
  AdminVoucherNotifyResponseDto,
  AdminVoucherResponseDto,
} from '../dtos/admin-voucher.dto.js';

@ApiTags('Admin - Vouchers')
@ApiBearerAuth()
@Controller('admin/vouchers')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminVoucherController {
  constructor(private readonly adminVoucherService: AdminVoucherService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List all vouchers across platform with numbered pagination',
  })
  @ApiNumberedPageResponse(AdminVoucherResponseDto)
  @RequirePermissions(Permission.VOUCHERS_READ)
  async list(
    @Query() query: AdminListVouchersQueryDto,
  ): Promise<NumberedPage<AdminVoucherResponseDto>> {
    return this.adminVoucherService.listVouchers(query);
  }

  // Declared BEFORE `:id` to prevent route collision
  @Get('kpis')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get overall voucher KPIs and discount statistics' })
  @ApiResponse({ status: 200, type: AdminVoucherKpisDto })
  @RequirePermissions(Permission.VOUCHERS_READ)
  async kpis(): Promise<AdminVoucherKpisDto> {
    return this.adminVoucherService.getVoucherKpis();
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get full voucher detail by ID' })
  @ApiParam({ name: 'id', description: 'Voucher ID' })
  @ApiResponse({ status: 200, type: AdminVoucherResponseDto })
  @ApiResponse({ status: 404, description: 'Voucher not found' })
  @RequirePermissions(Permission.VOUCHERS_READ)
  async get(@Param('id') id: string): Promise<AdminVoucherResponseDto> {
    return this.adminVoucherService.getVoucherById(id);
  }

  @Post()
  @Idempotent({ scope: 'admin:voucher:create' })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new voucher' })
  @ApiResponse({ status: 201, type: AdminVoucherResponseDto })
  @ApiResponse({ status: 409, description: 'Voucher code already exists' })
  @RequirePermissions(Permission.VOUCHERS_CREATE)
  async create(
    @Body() body: AdminCreateVoucherDto,
  ): Promise<AdminVoucherResponseDto> {
    return this.adminVoucherService.createVoucher(body);
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update voucher details' })
  @ApiParam({ name: 'id', description: 'Voucher ID' })
  @ApiResponse({ status: 200, type: AdminVoucherResponseDto })
  @ApiResponse({ status: 404, description: 'Voucher not found' })
  @RequirePermissions(Permission.VOUCHERS_UPDATE)
  async update(
    @Param('id') id: string,
    @Body() body: AdminUpdateVoucherDto,
  ): Promise<AdminVoucherResponseDto> {
    return this.adminVoucherService.updateVoucher(id, body);
  }

  @Patch(':id/status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Toggle voucher active status' })
  @ApiParam({ name: 'id', description: 'Voucher ID' })
  @ApiResponse({ status: 200, type: AdminVoucherResponseDto })
  @ApiResponse({ status: 404, description: 'Voucher not found' })
  @RequirePermissions(Permission.VOUCHERS_UPDATE)
  async updateStatus(
    @Param('id') id: string,
    @Body() body: AdminUpdateVoucherStatusDto,
  ): Promise<AdminVoucherResponseDto> {
    return this.adminVoucherService.updateVoucherStatus(id, body.active);
  }

  @Post(':id/notify')
  @Idempotent({ scope: 'admin:voucher:notify' })
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Broadcast notification about an active voucher to customers',
  })
  @ApiParam({ name: 'id', description: 'Voucher ID' })
  @ApiResponse({ status: 202, type: AdminVoucherNotifyResponseDto })
  @ApiResponse({ status: 404, description: 'Voucher not found (VOU-001)' })
  @ApiResponse({
    status: 409,
    description: 'Voucher inactive/expired (NTF-002) or in cooldown (NTF-003)',
  })
  @RequirePermissions(Permission.VOUCHERS_UPDATE)
  async notify(
    @Param('id') id: string,
  ): Promise<AdminVoucherNotifyResponseDto> {
    return this.adminVoucherService.notifyVoucher(id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a voucher if it has never been used in orders',
  })
  @ApiParam({ name: 'id', description: 'Voucher ID' })
  @ApiResponse({ status: 204, description: 'Deleted' })
  @ApiResponse({
    status: 409,
    description: 'Cannot delete voucher that has orders; disable it instead',
  })
  @ApiResponse({ status: 404, description: 'Voucher not found' })
  @RequirePermissions(Permission.VOUCHERS_DELETE)
  async delete(@Param('id') id: string): Promise<void> {
    return this.adminVoucherService.deleteVoucher(id);
  }
}
