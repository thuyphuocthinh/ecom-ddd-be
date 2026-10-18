import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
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
  type PagedResult,
} from '@/core/index.js';
import { AdminInventoryService } from '../../application/services/admin-inventory.service.js';
import {
  AdminAdjustStockDto,
  AdminInventoryItemDto,
  AdminInventoryStatsDto,
  AdminListInventoryQueryDto,
} from '../dtos/admin-inventory.dto.js';

@ApiTags('Admin - Inventory')
@ApiBearerAuth()
@Controller('admin/inventory')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminInventoryController {
  constructor(private readonly adminInventoryService: AdminInventoryService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List inventory status for all SKUs with numbered pagination',
  })
  @ApiResponse({ status: 200, type: [AdminInventoryItemDto] })
  async list(
    @Query() query: AdminListInventoryQueryDto,
  ): Promise<PagedResult<AdminInventoryItemDto>> {
    return this.adminInventoryService.listInventory(query);
  }

  @Get('stats')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get overall inventory statistics and counts' })
  @ApiResponse({ status: 200, type: AdminInventoryStatsDto })
  async stats(): Promise<AdminInventoryStatsDto> {
    return this.adminInventoryService.getInventoryStats();
  }

  @Get('export-csv')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Export inventory as CSV (UTF-8 BOM)' })
  @ApiResponse({ status: 200, description: 'CSV file download' })
  async exportCsv(
    @Query() query: AdminListInventoryQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const csv = await this.adminInventoryService.exportInventoryCsv(query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="inventory.csv"',
    );
    res.send(csv);
  }

  @Patch(':skuId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Adjust total physical stock on hand for a SKU',
    description:
      'Total stock cannot be less than the current quantity held for pending orders. Automatically invalidates Redis availability counter.',
  })
  @ApiParam({ name: 'skuId', description: 'SKU ID' })
  @ApiResponse({ status: 200, type: AdminInventoryItemDto })
  @ApiResponse({
    status: 400,
    description: 'Total stock is less than currently reserved quantity',
  })
  @ApiResponse({ status: 404, description: 'SKU not found' })
  async adjust(
    @Param('skuId') skuId: string,
    @Body() body: AdminAdjustStockDto,
  ): Promise<AdminInventoryItemDto> {
    return this.adminInventoryService.adjustStock(skuId, body);
  }
}
