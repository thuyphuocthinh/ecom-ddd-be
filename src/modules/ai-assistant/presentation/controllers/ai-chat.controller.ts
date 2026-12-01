import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  buildTTL,
  CurrentUser,
  JwtAuthGuard,
  Permission,
  PermissionsGuard,
  RateLimit,
  RequirePermissions,
  SkipTimeout,
  type ICurrentUser,
} from '@/core/index.js';
import type { StopTurnResult } from '../../application/services/agent-proxy.service.js';
import { AiChatService } from '../../application/services/ai-chat.service.js';
import {
  AiApproveRequestDto,
  AiChatRequestDto,
  AiHistoryQueryDto,
  AiStopRequestDto,
  AiStreamReconnectQueryDto,
} from '../dtos/ai-chat.dto.js';

const GUEST_CHAT_LIMIT = {
  limit: 20,
  window: buildTTL('MINUTE', 1),
  key: 'ip',
} as const;

const USER_CHAT_LIMIT = {
  limit: 30,
  window: buildTTL('MINUTE', 1),
  key: 'user',
} as const;

const READ_LIMIT = {
  limit: 60,
  window: buildTTL('MINUTE', 1),
  key: 'user',
} as const;

@ApiTags('AI Assistant')
@Controller()
export class AiChatController {
  constructor(private readonly aiChatService: AiChatService) {}

  @Post('ai/guest/chat')
  @RateLimit(GUEST_CHAT_LIMIT)
  @SkipTimeout()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Guest storefront AI chat (public catalog read-only)',
  })
  @ApiProduces('text/event-stream')
  guestChat(
    @Body() dto: AiChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    return this.aiChatService.streamGuestChat(dto, res);
  }

  @Post('ai/guest/stop')
  @RateLimit(GUEST_CHAT_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Stop active guest AI stream turn' })
  guestStop(@Body() dto: AiStopRequestDto): Promise<StopTurnResult> {
    return this.aiChatService.stopGuestTurn(dto);
  }

  @Post('ai/chat')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(USER_CHAT_LIMIT)
  @SkipTimeout()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Customer AI chat with Scoped Delegation Token' })
  @ApiProduces('text/event-stream')
  customerChat(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: AiChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    return this.aiChatService.streamCustomerChat(user.id, dto, res);
  }

  @Post('ai/approve')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(USER_CHAT_LIMIT)
  @SkipTimeout()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Approve/Reject HITL action with freshly minted Delegation Token',
  })
  @ApiProduces('text/event-stream')
  customerApprove(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: AiApproveRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    return this.aiChatService.approveCustomerAction(user.id, dto, res);
  }

  @Post('ai/stop')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(USER_CHAT_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Stop active customer AI stream turn' })
  customerStop(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: AiStopRequestDto,
  ): Promise<StopTurnResult> {
    return this.aiChatService.stopCustomerTurn(user.id, dto);
  }

  @Get('ai/stream')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(READ_LIMIT)
  @SkipTimeout()
  @ApiOperation({ summary: 'Reconnect to an active AI SSE stream' })
  @ApiProduces('text/event-stream')
  reconnectStream(
    @CurrentUser() user: ICurrentUser,
    @Query() query: AiStreamReconnectQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    return this.aiChatService.reconnectCustomerStream(user.id, query, res);
  }

  @Get('ai/history')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(READ_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get AI chat history for a session' })
  getHistory(
    @CurrentUser() user: ICurrentUser,
    @Query() query: AiHistoryQueryDto,
  ): Promise<unknown> {
    return this.aiChatService.getCustomerHistory(user.id, query);
  }

  @Post('admin/ai/orders/chat')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions(Permission.ORDERS_READ)
  @ApiBearerAuth()
  @RateLimit(USER_CHAT_LIMIT)
  @SkipTimeout()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Ops Orders Copilot chat' })
  @ApiProduces('text/event-stream')
  opsOrdersChat(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: AiChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    return this.aiChatService.streamOpsChat('ops-orders', user.id, dto, res);
  }

  @Post('admin/ai/inventory/chat')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions(Permission.INVENTORY_READ)
  @ApiBearerAuth()
  @RateLimit(USER_CHAT_LIMIT)
  @SkipTimeout()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Ops Inventory Copilot chat' })
  @ApiProduces('text/event-stream')
  opsInventoryChat(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: AiChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    return this.aiChatService.streamOpsChat('ops-inventory', user.id, dto, res);
  }

  @Post('admin/ai/analytics/chat')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions(Permission.DASHBOARD_READ)
  @ApiBearerAuth()
  @RateLimit(USER_CHAT_LIMIT)
  @SkipTimeout()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Ops Analytics Copilot chat' })
  @ApiProduces('text/event-stream')
  opsAnalyticsChat(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: AiChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    return this.aiChatService.streamOpsChat('ops-analytics', user.id, dto, res);
  }

  @Post('admin/ai/all/chat')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(USER_CHAT_LIMIT)
  @SkipTimeout()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Ops Cross-Domain AI chat (Orders + Inventory + Analytics by RBAC)',
  })
  @ApiProduces('text/event-stream')
  opsAllChat(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: AiChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    return this.aiChatService.streamAllOpsChat(user.id, dto, res);
  }

  @Post('admin/ai/approve')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(USER_CHAT_LIMIT)
  @SkipTimeout()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Ops Copilot HITL approval with live granted scopes',
  })
  @ApiProduces('text/event-stream')
  opsApprove(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: AiApproveRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    return this.aiChatService.approveOpsAction(user.id, dto, res);
  }

  @Post('admin/ai/stop')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(USER_CHAT_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Stop active Ops Copilot AI stream turn' })
  opsStop(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: AiStopRequestDto,
  ): Promise<StopTurnResult> {
    return this.aiChatService.stopOpsTurn(user.id, dto);
  }
}
