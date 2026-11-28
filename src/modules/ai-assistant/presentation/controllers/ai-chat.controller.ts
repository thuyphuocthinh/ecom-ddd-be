import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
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
  AiAssistantErrorCodes,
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
import {
  MCP_USER_PERMISSION_PORT,
  type IMcpUserPermissionPort,
} from '../../application/ports/mcp-user-permission.port.js';
import { AgentProxyService } from '../../application/services/agent-proxy.service.js';
import { AiSessionOwnershipService } from '../../application/services/ai-session-ownership.service.js';
import { DelegationTokenService } from '../../application/services/delegation-token.service.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';
import {
  CUSTOMER_DELEGATION_SCOPES,
  CUSTOMER_MCP_PROVIDERS,
  GUEST_MCP_PROVIDERS,
  OPS_DOMAIN_REQUIRED_PERMISSIONS,
  OPS_DOMAIN_TO_MCP_PROVIDERS,
  type OpsChatDomain,
} from '../../domain/types/ai-assistant.types.js';
import {
  AiApproveRequestDto,
  AiChatRequestDto,
  AiHistoryQueryDto,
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
  constructor(
    private readonly delegationTokenService: DelegationTokenService,
    private readonly agentProxy: AgentProxyService,
    private readonly sessionOwnership: AiSessionOwnershipService,
    @Inject(MCP_USER_PERMISSION_PORT)
    private readonly userPermissionPort: IMcpUserPermissionPort,
  ) {}

  @Post('ai/guest/chat')
  @RateLimit(GUEST_CHAT_LIMIT)
  @SkipTimeout()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Guest storefront AI chat (public catalog read-only)',
  })
  @ApiProduces('text/event-stream')
  async guestChat(
    @Body() dto: AiChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    if (dto.sessionId) {
      await this.sessionOwnership.claimIfUnownedOrVerify(
        dto.sessionId,
        'guest',
      );
    }
    await this.agentProxy.streamChat(
      { ...dto, allowedProviders: GUEST_MCP_PROVIDERS },
      undefined,
      res,
      (sid) => this.sessionOwnership.bindSessionOwner(sid, 'guest'),
    );
  }

  @Post('ai/chat')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(USER_CHAT_LIMIT)
  @SkipTimeout()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Customer AI chat with Scoped Delegation Token' })
  @ApiProduces('text/event-stream')
  async customerChat(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: AiChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    if (dto.sessionId) {
      await this.sessionOwnership.claimIfUnownedOrVerify(
        dto.sessionId,
        user.id,
      );
    }
    const token = await this.delegationTokenService.mintToken(
      user.id,
      CUSTOMER_DELEGATION_SCOPES,
    );
    await this.agentProxy.streamChat(
      { ...dto, allowedProviders: CUSTOMER_MCP_PROVIDERS },
      token,
      res,
      (sid) => this.sessionOwnership.bindSessionOwner(sid, user.id),
    );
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
  async customerApprove(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: AiApproveRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    await this.sessionOwnership.assertOwner(dto.sessionId, user.id);
    const token = await this.delegationTokenService.mintToken(
      user.id,
      CUSTOMER_DELEGATION_SCOPES,
    );
    await this.agentProxy.streamApprove(dto, token, res);
  }

  @Get('ai/stream')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(READ_LIMIT)
  @SkipTimeout()
  @ApiOperation({ summary: 'Reconnect to an active AI SSE stream' })
  @ApiProduces('text/event-stream')
  async reconnectStream(
    @CurrentUser() user: ICurrentUser,
    @Query() query: AiStreamReconnectQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    await this.sessionOwnership.assertOwner(query.sessionId, user.id);
    const token = await this.delegationTokenService.mintToken(
      user.id,
      CUSTOMER_DELEGATION_SCOPES,
    );
    await this.agentProxy.reconnectStream(
      { sessionId: query.sessionId, messageId: query.messageId },
      token,
      res,
    );
  }

  @Get('ai/history')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(READ_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get AI chat history for a session' })
  async getHistory(
    @CurrentUser() user: ICurrentUser,
    @Query() query: AiHistoryQueryDto,
  ): Promise<unknown> {
    await this.sessionOwnership.assertOwner(query.sessionId, user.id);
    const token = await this.delegationTokenService.mintToken(
      user.id,
      CUSTOMER_DELEGATION_SCOPES,
    );
    return this.agentProxy.getHistory(
      {
        sessionId: query.sessionId,
        ...(query.limit !== undefined ? { limit: String(query.limit) } : {}),
      },
      token,
    );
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
  async opsOrdersChat(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: AiChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    await this.streamOpsChat('ops-orders', user, dto, res);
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
  async opsInventoryChat(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: AiChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    await this.streamOpsChat('ops-inventory', user, dto, res);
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
  async opsAnalyticsChat(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: AiChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    await this.streamOpsChat('ops-analytics', user, dto, res);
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
  async opsApprove(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: AiApproveRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    const scopes = await this.userPermissionPort.getGrantedOpsScopes(user.id);
    if (scopes.length === 0) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE,
        'No operational permissions granted',
      );
    }
    await this.sessionOwnership.assertOwner(dto.sessionId, user.id);
    const token = await this.delegationTokenService.mintToken(user.id, scopes);
    await this.agentProxy.streamApprove(dto, token, res);
  }

  private async streamOpsChat(
    domain: OpsChatDomain,
    user: ICurrentUser,
    dto: AiChatRequestDto,
    res: Response,
  ): Promise<void> {
    if (dto.sessionId) {
      await this.sessionOwnership.claimIfUnownedOrVerify(
        dto.sessionId,
        user.id,
      );
    }
    const scope = OPS_DOMAIN_REQUIRED_PERMISSIONS[domain].scope;
    const token = await this.delegationTokenService.mintToken(user.id, [scope]);
    await this.agentProxy.streamChat(
      { ...dto, allowedProviders: OPS_DOMAIN_TO_MCP_PROVIDERS[domain] },
      token,
      res,
      (sid) => this.sessionOwnership.bindSessionOwner(sid, user.id),
    );
  }
}
