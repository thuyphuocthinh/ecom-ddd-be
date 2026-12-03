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
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  buildTTL,
  CurrentUser,
  JwtAuthGuard,
  MaxBodySizeGuard,
  Permission,
  PermissionsGuard,
  RateLimit,
  RequirePermissions,
  SkipTimeout,
  ValidateImagePipe,
  type ICurrentUser,
  type NumberedPage,
  type ValidatedImageFile,
} from '@/core/index.js';
import type { StopTurnResult } from '../../application/services/agent-proxy.service.js';
import { AiChatSessionService } from '../../application/services/ai-chat-session.service.js';
import { AiChatService } from '../../application/services/ai-chat.service.js';
import {
  AI_CHAT_IMAGE_MAX_BYTES,
  AI_CHAT_IMAGE_REQUEST_MAX_BYTES,
  AiImageUploadService,
  type UploadedAiImageResult,
} from '../../application/services/ai-image-upload.service.js';
import type { AiChatSessionSummary } from '../../domain/types/ai-chat-session.types.js';
import {
  AiAdminListSessionsQueryDto,
  AiApproveRequestDto,
  AiChatRequestDto,
  AiHistoryQueryDto,
  AiListSessionsQueryDto,
  AiRenameSessionDto,
  AiSessionIdParamDto,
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

const IMAGE_UPLOAD_LIMIT = {
  limit: 10,
  window: buildTTL('MINUTE', 1),
  key: 'user',
} as const;

const AI_IMAGE_INTERCEPTOR = FileInterceptor('file', {
  limits: {
    fileSize: AI_CHAT_IMAGE_MAX_BYTES,
    files: 1,
    fields: 0,
    parts: 1,
    headerPairs: 20,
  },
});

const AI_IMAGE_PIPE = new ValidateImagePipe({
  maxBytes: AI_CHAT_IMAGE_MAX_BYTES,
});

const GUEST_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

function resolveGuestOwnerKey(req: Request): string {
  const rawHeader = req.headers?.['x-guest-id'];
  const guestId = (Array.isArray(rawHeader) ? rawHeader[0] : rawHeader)?.trim();
  if (guestId && GUEST_ID_PATTERN.test(guestId)) {
    return `guest:${guestId}`;
  }
  const clientIp = req.ip?.trim() || 'anonymous';
  return `guest:ip:${clientIp}`;
}

@ApiTags('AI Assistant')
@Controller()
export class AiChatController {
  constructor(
    private readonly aiChatService: AiChatService,
    private readonly aiImageUploadService: AiImageUploadService,
    private readonly aiChatSessionService: AiChatSessionService,
  ) {}

  @Post('ai/guest/chat')
  @RateLimit(GUEST_CHAT_LIMIT)
  @SkipTimeout()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Guest storefront AI chat (public catalog read-only)',
  })
  @ApiProduces('text/event-stream')
  guestChat(
    @Req() req: Request,
    @Body() dto: AiChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    return this.aiChatService.streamGuestChat(
      dto,
      res,
      resolveGuestOwnerKey(req),
    );
  }

  @Post('ai/guest/stop')
  @RateLimit(GUEST_CHAT_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Stop active guest AI stream turn' })
  guestStop(
    @Req() req: Request,
    @Body() dto: AiStopRequestDto,
  ): Promise<StopTurnResult> {
    return this.aiChatService.stopGuestTurn(dto, resolveGuestOwnerKey(req));
  }

  @Get('ai/guest/stream')
  @RateLimit(GUEST_CHAT_LIMIT)
  @SkipTimeout()
  @ApiOperation({ summary: 'Reconnect to an active guest AI SSE stream' })
  @ApiProduces('text/event-stream')
  guestReconnectStream(
    @Req() req: Request,
    @Query() query: AiStreamReconnectQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    return this.aiChatService.reconnectGuestStream(
      query,
      res,
      resolveGuestOwnerKey(req),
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

  @Get('ai/sessions')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(READ_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List customer AI chat sessions' })
  listCustomerSessions(
    @CurrentUser() user: ICurrentUser,
    @Query() query: AiListSessionsQueryDto,
  ): Promise<NumberedPage<AiChatSessionSummary>> {
    return this.aiChatSessionService.listCustomerSessions(user.id, query);
  }

  @Patch('ai/sessions/:sessionId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(USER_CHAT_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rename a customer AI chat session' })
  renameCustomerSession(
    @CurrentUser() user: ICurrentUser,
    @Param() params: AiSessionIdParamDto,
    @Body() dto: AiRenameSessionDto,
  ): Promise<AiChatSessionSummary> {
    return this.aiChatSessionService.renameCustomerSession(
      user.id,
      params.sessionId,
      dto.title,
    );
  }

  @Delete('ai/sessions/:sessionId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(USER_CHAT_LIMIT)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Archive a customer AI chat session' })
  archiveCustomerSession(
    @CurrentUser() user: ICurrentUser,
    @Param() params: AiSessionIdParamDto,
  ): Promise<void> {
    return this.aiChatSessionService.archiveCustomerSession(
      user.id,
      params.sessionId,
    );
  }

  @Post('ai/images')
  @UseGuards(JwtAuthGuard, MaxBodySizeGuard(AI_CHAT_IMAGE_REQUEST_MAX_BYTES))
  @ApiBearerAuth()
  @RateLimit(IMAGE_UPLOAD_LIMIT)
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(AI_IMAGE_INTERCEPTOR)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOperation({ summary: 'Upload an image attachment for Customer AI chat' })
  uploadCustomerImage(
    @CurrentUser() user: ICurrentUser,
    @UploadedFile(AI_IMAGE_PIPE) image: ValidatedImageFile,
  ): Promise<UploadedAiImageResult> {
    return this.aiImageUploadService.uploadChatImage(
      `customer-${user.id}`,
      image,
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

  @Get('admin/ai/stream')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(READ_LIMIT)
  @SkipTimeout()
  @ApiOperation({ summary: 'Reconnect to an active Ops Copilot SSE stream' })
  @ApiProduces('text/event-stream')
  opsReconnectStream(
    @CurrentUser() user: ICurrentUser,
    @Query() query: AiStreamReconnectQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    return this.aiChatService.reconnectOpsStream(user.id, query, res);
  }

  @Get('admin/ai/history')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(READ_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get Ops Copilot AI chat history for a session' })
  opsHistory(
    @CurrentUser() user: ICurrentUser,
    @Query() query: AiHistoryQueryDto,
  ): Promise<unknown> {
    return this.aiChatService.getOpsHistory(user.id, query);
  }

  @Get('admin/ai/sessions')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(READ_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List Ops Copilot AI chat sessions' })
  listOpsSessions(
    @CurrentUser() user: ICurrentUser,
    @Query() query: AiAdminListSessionsQueryDto,
  ): Promise<NumberedPage<AiChatSessionSummary>> {
    return this.aiChatSessionService.listOpsSessions(user.id, query);
  }

  @Patch('admin/ai/sessions/:sessionId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(USER_CHAT_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rename an Ops Copilot AI chat session' })
  renameOpsSession(
    @CurrentUser() user: ICurrentUser,
    @Param() params: AiSessionIdParamDto,
    @Body() dto: AiRenameSessionDto,
  ): Promise<AiChatSessionSummary> {
    return this.aiChatSessionService.renameOpsSession(
      user.id,
      params.sessionId,
      dto.title,
    );
  }

  @Delete('admin/ai/sessions/:sessionId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @RateLimit(USER_CHAT_LIMIT)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Archive an Ops Copilot AI chat session' })
  archiveOpsSession(
    @CurrentUser() user: ICurrentUser,
    @Param() params: AiSessionIdParamDto,
  ): Promise<void> {
    return this.aiChatSessionService.archiveOpsSession(
      user.id,
      params.sessionId,
    );
  }

  @Post('admin/ai/images')
  @UseGuards(JwtAuthGuard, MaxBodySizeGuard(AI_CHAT_IMAGE_REQUEST_MAX_BYTES))
  @ApiBearerAuth()
  @RateLimit(IMAGE_UPLOAD_LIMIT)
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(AI_IMAGE_INTERCEPTOR)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOperation({
    summary: 'Upload an image attachment for Ops Copilot AI chat',
  })
  uploadAdminImage(
    @CurrentUser() user: ICurrentUser,
    @UploadedFile(AI_IMAGE_PIPE) image: ValidatedImageFile,
  ): Promise<UploadedAiImageResult> {
    return this.aiImageUploadService.uploadChatImage(`admin-${user.id}`, image);
  }
}
