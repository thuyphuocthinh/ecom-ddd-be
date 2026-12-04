import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentUser,
  Idempotent,
  JwtAuthGuard,
  Permission,
  PermissionsGuard,
  RequirePermissions,
  type ICurrentUser,
  type NumberedPage,
} from '@/core/index.js';
import { SupportTicketService } from '../../application/index.js';
import {
  ListAdminTicketsQueryDto,
  ReplyStaffTicketDto,
  UpdateSupportTicketDto,
} from '../dtos/support-ticket.dto.js';
import {
  SupportTicketViewMapper,
  type SupportTicketDetailResponse,
  type SupportTicketSummaryResponse,
} from '../mappers/support-ticket-view.mapper.js';

@ApiTags('Admin - Support Tickets')
@ApiBearerAuth()
@Controller('admin/support/tickets')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminSupportTicketController {
  constructor(private readonly supportService: SupportTicketService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.SUPPORT_READ)
  @ApiOperation({ summary: 'Danh sách phiếu hỗ trợ (Admin/CSKH)' })
  async list(
    @Query() query: ListAdminTicketsQueryDto,
  ): Promise<NumberedPage<SupportTicketSummaryResponse>> {
    const page = await this.supportService.listAdminTickets(query);
    return {
      data: page.data.map(SupportTicketViewMapper.toSummary),
      meta: page.meta,
    };
  }

  // Đặt TRƯỚC `:id` để tránh route collision
  @Get('counts')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.SUPPORT_READ)
  @ApiOperation({ summary: 'Đếm số lượng phiếu theo từng trạng thái' })
  async counts(): Promise<Record<string, number>> {
    const counts = await this.supportService.getAdminTicketCounts();
    return SupportTicketViewMapper.toCounts(counts);
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.SUPPORT_READ)
  @ApiOperation({ summary: 'Chi tiết phiếu hỗ trợ & tóm tắt bàn giao AI' })
  async get(@Param('id') id: string): Promise<SupportTicketDetailResponse> {
    const ticket = await this.supportService.getAdminTicketDetail(id);
    return SupportTicketViewMapper.toDetail(ticket);
  }

  @Post(':id/claim')
  @Idempotent({ scope: 'admin:support:tickets:claim' })
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.SUPPORT_WRITE)
  @ApiOperation({
    summary:
      'Nhận xử lý phiếu (atomic, trả 409 SUP-005 nếu nhân viên khác vừa nhận)',
  })
  async claim(
    @CurrentUser() staff: ICurrentUser,
    @Param('id') id: string,
  ): Promise<SupportTicketDetailResponse> {
    const ticket = await this.supportService.claimAsStaff(staff.id, id);
    return SupportTicketViewMapper.toDetail(ticket);
  }

  @Post(':id/reply')
  @Idempotent({ scope: 'admin:support:tickets:reply' })
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(Permission.SUPPORT_WRITE)
  @ApiOperation({
    summary: 'Nhân viên CSKH phản hồi (atomic + tự gửi email thông báo)',
  })
  async reply(
    @CurrentUser() staff: ICurrentUser,
    @Param('id') id: string,
    @Body() dto: ReplyStaffTicketDto,
  ): Promise<SupportTicketDetailResponse> {
    const ticket = await this.supportService.replyAsStaff(staff.id, id, {
      body: dto.body,
      nextStatus: dto.nextStatus,
      isInternal: dto.isInternal,
      attachments: dto.attachments,
      expectedVersion: dto.expectedVersion,
    });
    return SupportTicketViewMapper.toDetail(ticket);
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.SUPPORT_WRITE)
  @ApiOperation({
    summary: 'Cập nhật trạng thái / độ ưu tiên / người phụ trách (OCC version)',
  })
  async update(
    @CurrentUser() staff: ICurrentUser,
    @Param('id') id: string,
    @Body() dto: UpdateSupportTicketDto,
  ): Promise<SupportTicketDetailResponse> {
    const ticket = await this.supportService.updateAsAdmin(id, dto, staff.id);
    return SupportTicketViewMapper.toDetail(ticket);
  }
}
