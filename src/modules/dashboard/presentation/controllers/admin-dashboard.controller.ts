import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  Permission,
} from '@/core/index.js';
import { AdminDashboardService } from '../../application/services/admin-dashboard.service.js';
import {
  AdminDashboardKpisResponseDto,
  AdminDashboardQueryDto,
  AdminTopProductsQueryDto,
  ChartDataPointDto,
  TopProductDto,
} from '../dtos/admin-dashboard.dto.js';

@ApiTags('Admin - Dashboard')
@ApiBearerAuth()
@Controller('admin/dashboard')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(Permission.DASHBOARD_READ)
export class AdminDashboardController {
  constructor(private readonly adminDashboardService: AdminDashboardService) {}

  @Get('kpis')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get overview KPIs for the admin dashboard' })
  @ApiResponse({ status: 200, type: AdminDashboardKpisResponseDto })
  async getKpis(
    @Query() query: AdminDashboardQueryDto,
  ): Promise<AdminDashboardKpisResponseDto> {
    return this.adminDashboardService.getKpis(query.rangeDays);
  }

  @Get('revenue-chart')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Get revenue chart data points comparing current vs previous period',
  })
  @ApiResponse({ status: 200, type: [ChartDataPointDto] })
  async getRevenueChart(
    @Query() query: AdminDashboardQueryDto,
  ): Promise<ChartDataPointDto[]> {
    return this.adminDashboardService.getRevenueChart(query.rangeDays);
  }

  @Get('top-products')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get top performing products by revenue and units sold',
  })
  @ApiResponse({ status: 200, type: [TopProductDto] })
  async getTopProducts(
    @Query() query: AdminTopProductsQueryDto,
  ): Promise<TopProductDto[]> {
    return this.adminDashboardService.getTopProducts(query.limit);
  }
}
