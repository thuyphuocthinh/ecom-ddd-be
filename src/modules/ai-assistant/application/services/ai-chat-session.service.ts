import { Inject, Injectable, Logger } from '@nestjs/common';
import { AiAssistantErrorCodes, type NumberedPage } from '@/core/index.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';
import {
  AI_CHAT_SESSION_REPOSITORY,
  AiChatScope,
  buildAiMessagePreview,
  buildAiSessionTitle,
  type AdminSessionDomain,
  type AiChatSessionSummary,
  type IAiChatSessionRepository,
  type RecordAiChatTurnInput,
} from '../../domain/types/ai-chat-session.types.js';
import {
  MCP_USER_PERMISSION_PORT,
  type IMcpUserPermissionPort,
} from '../ports/mcp-user-permission.port.js';

@Injectable()
export class AiChatSessionService {
  private readonly logger = new Logger(AiChatSessionService.name);

  constructor(
    @Inject(AI_CHAT_SESSION_REPOSITORY)
    private readonly sessionRepo: IAiChatSessionRepository,
    @Inject(MCP_USER_PERMISSION_PORT)
    private readonly userPermissionPort: IMcpUserPermissionPort,
  ) {}

  async recordTurn(input: RecordAiChatTurnInput): Promise<void> {
    const sessionId = input.sessionId.trim();
    const userId = input.userId.trim();
    if (!sessionId || !userId) return;

    try {
      await this.sessionRepo.upsertTurn({
        ...input,
        sessionId,
        userId,
        title: buildAiSessionTitle(input.prompt),
        lastMessagePreview: buildAiMessagePreview(input.prompt),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to record AI chat session metadata: ${message}`);
    }
  }

  listCustomerSessions(
    userId: string,
    query: { page?: number; limit?: number },
  ): Promise<NumberedPage<AiChatSessionSummary>> {
    return this.sessionRepo.listByUser({
      userId,
      scope: AiChatScope.CUSTOMER,
      page: query.page,
      limit: query.limit,
    });
  }

  archiveCustomerSession(userId: string, sessionId: string): Promise<void> {
    return this.archiveScopedSession({
      sessionId,
      userId,
      scope: AiChatScope.CUSTOMER,
    });
  }

  async listOpsSessions(
    userId: string,
    query: { domain?: AdminSessionDomain; page?: number; limit?: number },
  ): Promise<NumberedPage<AiChatSessionSummary>> {
    await this.assertHasOpsScope(userId);
    return this.sessionRepo.listByUser({
      userId,
      scope: AiChatScope.ADMIN,
      domain: query.domain,
      page: query.page,
      limit: query.limit,
    });
  }

  async archiveOpsSession(userId: string, sessionId: string): Promise<void> {
    await this.assertHasOpsScope(userId);
    await this.archiveScopedSession({
      sessionId,
      userId,
      scope: AiChatScope.ADMIN,
    });
  }

  private async archiveScopedSession(criteria: {
    sessionId: string;
    userId: string;
    scope: AiChatScope;
  }): Promise<void> {
    const archived = await this.sessionRepo.archiveByUser(criteria);
    if (!archived) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.SESSION_NOT_FOUND,
      );
    }
  }

  private async assertHasOpsScope(userId: string): Promise<void> {
    const scopes = await this.userPermissionPort.getGrantedOpsScopes(userId);
    if (scopes.length === 0) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE,
        'No operational permissions granted',
      );
    }
  }
}
