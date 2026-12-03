import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  buildTTL,
  CurrentUser,
  Idempotent,
  JwtAuthGuard,
  RateLimit,
  type ICurrentUser,
  type NumberedPage,
} from '@/core/index.js';
import { SupportTicketService } from '../../application/index.js';
import {
  CreateSupportTicketDto,
  ListCustomerTicketsQueryDto,
  ReplyCustomerTicketDto,
} from '../dtos/support-ticket.dto.js';
import {
  SupportTicketViewMapper,
  type SupportTicketDetailResponse,
  type SupportTicketSummaryResponse,
} from '../mappers/support-ticket-view.mapper.js';

const TICKET_WRITE_LIMIT = {
  limit: 10,
  window: buildTTL('MINUTE', 1),
  key: 'user',
} as const;

const TICKET_READ_LIMIT = {
  limit: 60,
  window: buildTTL('MINUTE', 1),
  key: 'user',
} as const;

@ApiTags('Support Tickets')
@ApiBearerAuth()
@Controller('support/tickets')
@UseGuards(JwtAuthGuard)
export class SupportTicketController {
  constructor(private readonly supportService: SupportTicketService) {}

  @Post()
  @Idempotent({ scope: 'support:tickets:create' })
  @RateLimit(TICKET_WRITE_LIMIT)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Khách hàng tạo phiếu hỗ trợ / chuyển CSKH' })
  async create(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: CreateSupportTicketDto,
  ): Promise<SupportTicketDetailResponse> {
    const ticket = await this.supportService.createCustomerTicket(user.id, dto);
    return SupportTicketViewMapper.toDetail(ticket);
  }

  @Get()
  @RateLimit(TICKET_READ_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Danh sách phiếu hỗ trợ của tôi' })
  async list(
    @CurrentUser() user: ICurrentUser,
    @Query() query: ListCustomerTicketsQueryDto,
  ): Promise<NumberedPage<SupportTicketSummaryResponse>> {
    const page = await this.supportService.listCustomerTickets({
      userId: user.id,
      status: query.status,
      page: query.page,
      limit: query.limit,
    });
    return {
      data: page.data.map(SupportTicketViewMapper.toSummary),
      meta: page.meta,
    };
  }

  @Get(':id')
  @RateLimit(TICKET_READ_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Chi tiết phiếu hỗ trợ & luồng trao đổi' })
  async get(
    @CurrentUser() user: ICurrentUser,
    @Param('id') id: string,
  ): Promise<SupportTicketDetailResponse> {
    const ticket = await this.supportService.getCustomerTicketDetail(
      user.id,
      id,
    );
    return SupportTicketViewMapper.toDetail(ticket);
  }

  @Post(':id/messages')
  @Idempotent({ scope: 'support:tickets:reply' })
  @RateLimit(TICKET_WRITE_LIMIT)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Khách hàng gửi tin nhắn bổ sung' })
  async reply(
    @CurrentUser() user: ICurrentUser,
    @Param('id') id: string,
    @Body() dto: ReplyCustomerTicketDto,
  ): Promise<SupportTicketDetailResponse> {
    const ticket = await this.supportService.replyAsCustomer(
      user.id,
      id,
      dto.body,
      dto.attachments,
    );
    return SupportTicketViewMapper.toDetail(ticket);
  }
}
