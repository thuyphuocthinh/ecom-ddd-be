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
  Roles,
  RolesGuard,
  type PagedResult,
} from '@/core/index.js';
import {
  AdminOrderService,
  DeliverOrderCommand,
  ShipOrderCommand,
} from '../../application/index.js';
import type { Order } from '../../domain/index.js';
import { OrderResponseDto } from '../dtos/order.dto.js';
import {
  AdminCancelOrderDto,
  AdminListOrdersQueryDto,
  AdminOrderDetailDto,
  AdminOrderSummaryDto,
} from '../dtos/admin-order.dto.js';
import { OrderViewMapper } from '../mappers/order-view.mapper.js';

/**
 * Everything an admin does with orders:
 * - Read: List all orders across all users with numbered pagination, status counts, full order detail.
 * - State machine transitions: Ship, deliver, or cancel with automatic inventory release and voucher refund.
 */
@ApiTags('Admin - Orders')
@ApiBearerAuth()
@Controller('admin/orders')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminOrderController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly adminOrderService: AdminOrderService,
  ) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List all orders across all users (numbered pagination)',
    description:
      'Filter with `status`, `paymentMethod`, `createdFrom`, `createdTo`, and search with `q` (order id, recipient, phone, email).',
  })
  @ApiResponse({ status: 200, type: [AdminOrderSummaryDto] })
  async list(
    @Query() query: AdminListOrdersQueryDto,
  ): Promise<PagedResult<AdminOrderSummaryDto>> {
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
  })
  async counts(): Promise<Record<string, number>> {
    return this.adminOrderService.getOrderCounts();
  }

  // Declared BEFORE `:id` to prevent route collision
  @Get('export-csv')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Export orders matching filters as CSV (UTF-8 BOM)',
  })
  @ApiResponse({ status: 200, description: 'CSV file download' })
  async exportCsv(
    @Query() query: AdminListOrdersQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const csv = await this.adminOrderService.exportOrdersCsv(query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="orders.csv"');
    res.send(csv);
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get full details of any order' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, type: AdminOrderDetailDto })
  @ApiResponse({ status: 404, description: 'Order not found' })
  async get(@Param('id') id: string): Promise<AdminOrderDetailDto> {
    return this.adminOrderService.getOrderDetail(id);
  }

  @Post(':id/cancel')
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
  async cancel(
    @Param('id') id: string,
    @Body() body?: AdminCancelOrderDto,
  ): Promise<AdminOrderDetailDto> {
    return this.adminOrderService.cancelOrder(id, body);
  }

  @Post(':id/ship')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'CONFIRMED to SHIPPING' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, type: OrderResponseDto })
  @ApiResponse({ status: 404, description: 'No such order (ORD-002)' })
  @ApiResponse({ status: 409, description: 'Not CONFIRMED (ORD-006)' })
  async ship(@Param('id') id: string): Promise<OrderResponseDto> {
    const order = await this.commandBus.execute<ShipOrderCommand, Order>(
      new ShipOrderCommand(id),
    );
    return OrderViewMapper.toDetail(order);
  }

  @Post(':id/deliver')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'SHIPPING to DELIVERED' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, type: OrderResponseDto })
  @ApiResponse({ status: 404, description: 'No such order (ORD-002)' })
  @ApiResponse({ status: 409, description: 'Not SHIPPING (ORD-006)' })
  async deliver(@Param('id') id: string): Promise<OrderResponseDto> {
    const order = await this.commandBus.execute<DeliverOrderCommand, Order>(
      new DeliverOrderCommand(id),
    );
    return OrderViewMapper.toDetail(order);
  }
}
