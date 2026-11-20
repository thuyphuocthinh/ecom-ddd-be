import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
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
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  Permission,
  ApiNumberedPageResponse,
  Idempotent,
  type NumberedPage,
  SetTimeout,
} from '@/core/index.js';
import { AdminOrderService } from '../../application/index.js';
import {
  AdminCancelOrderDto,
  AdminListOrdersQueryDto,
  AdminOrderDetailDto,
  AdminOrderSummaryDto,
  AdminShipOrderDto,
} from '../dtos/admin-order.dto.js';

/**
 * Everything an admin does with orders:
 * - Read: List all orders across all users with numbered pagination, status counts, full order detail.
 * - State machine transitions: Ship, deliver, or cancel with automatic inventory release and voucher refund.
 *   Every transition answers with the full admin order detail, the same as reading the order.
 */
@ApiTags('Admin - Orders')
@ApiBearerAuth()
@Controller('admin/orders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminOrderController {
  constructor(private readonly adminOrderService: AdminOrderService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List all orders across all users (numbered pagination)',
    description:
      'Filter with `status`, `paymentMethod`, `createdFrom`, `createdTo`, and search with `q` (order id, or the account name, email, phone of the customer).',
  })
  @ApiNumberedPageResponse(AdminOrderSummaryDto)
  @RequirePermissions(Permission.ORDERS_READ)
  async list(
    @Query() query: AdminListOrdersQueryDto,
  ): Promise<NumberedPage<AdminOrderSummaryDto>> {
    return this.adminOrderService.listOrders(query);
  }

  // Declared BEFORE `:id`, or "counts" would be matched as an order id parameter
  @Get('counts')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Count orders by status across all users',
  })
  @ApiResponse({
    status: 200,
    description: 'Object with order count by status and total in key ""',
    schema: { type: 'object', additionalProperties: { type: 'number' } },
  })
  @RequirePermissions(Permission.ORDERS_READ)
  async counts(): Promise<Record<string, number>> {
    return this.adminOrderService.getOrderCounts();
  }

  // Declared BEFORE `:id` to prevent route collision
  @Get('export-csv')
  @SetTimeout(60_000)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Export orders matching filters as CSV (UTF-8 BOM Streaming)',
  })
  @ApiResponse({ status: 200, description: 'CSV file download' })
  @RequirePermissions(Permission.ORDERS_EXPORT)
  async exportCsv(
    @Query() query: AdminListOrdersQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="orders.csv"');

    // Streaming mode if createOrdersExportStream is available
    if (typeof this.adminOrderService.createOrdersExportStream === 'function') {
      res.write('\uFEFF');
      const stream = this.adminOrderService.createOrdersExportStream(query);
      stream.on('error', () => {
        if (!res.writableEnded) {
          res.end();
        }
      });
      stream.pipe(res);
      return;
    }

    const csv = await this.adminOrderService.exportOrdersCsv(query);
    res.send(csv);
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get full details of any order' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, type: AdminOrderDetailDto })
  @ApiResponse({ status: 404, description: 'Order not found' })
  @RequirePermissions(Permission.ORDERS_READ)
  async get(@Param('id') id: string): Promise<AdminOrderDetailDto> {
    return this.adminOrderService.getOrderDetail(id);
  }

  @Post(':id/cancel')
  @Idempotent({ scope: 'admin:orders:cancel' })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Admin cancels an order before it ships (PENDING or CONFIRMED)',
    description:
      'Releases held inventory, returns confirmed stock, refunds vouchers, and emits Outbox events.',
  })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, type: AdminOrderDetailDto })
  @ApiResponse({ status: 404, description: 'Order not found' })
  @ApiResponse({
    status: 409,
    description: 'Invalid state transition (ORD-006)',
  })
  @RequirePermissions(Permission.ORDERS_CANCEL)
  async cancel(
    @Param('id') id: string,
    @Body() body?: AdminCancelOrderDto,
  ): Promise<AdminOrderDetailDto> {
    return this.adminOrderService.cancelOrder(id, body);
  }

  @Post(':id/ship')
  @Idempotent({ scope: 'admin:orders:ship' })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'CONFIRMED to SHIPPING' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, type: AdminOrderDetailDto })
  @ApiResponse({ status: 404, description: 'No such order (ORD-002)' })
  @ApiResponse({ status: 409, description: 'Not CONFIRMED (ORD-006)' })
  @RequirePermissions(Permission.ORDERS_UPDATE_STATUS)
  async ship(
    @Param('id') id: string,
    @Body() body?: AdminShipOrderDto,
  ): Promise<AdminOrderDetailDto> {
    return body !== undefined
      ? this.adminOrderService.shipOrder(id, body)
      : this.adminOrderService.shipOrder(id);
  }

  @Post(':id/deliver')
  @Idempotent({ scope: 'admin:orders:deliver' })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'SHIPPING to DELIVERED' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, type: AdminOrderDetailDto })
  @ApiResponse({ status: 404, description: 'No such order (ORD-002)' })
  @ApiResponse({ status: 409, description: 'Not SHIPPING (ORD-006)' })
  @RequirePermissions(Permission.ORDERS_UPDATE_STATUS)
  async deliver(@Param('id') id: string): Promise<AdminOrderDetailDto> {
    return this.adminOrderService.deliverOrder(id);
  }
}
