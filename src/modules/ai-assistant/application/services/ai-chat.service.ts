import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { AiAssistantErrorCodes, Permission } from '@/core/index.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';
import {
  AiChatScope,
  type RecordAiChatTurnInput,
} from '../../domain/types/ai-chat-session.types.js';
import {
  CUSTOMER_DELEGATION_SCOPES,
  CUSTOMER_MCP_PROVIDERS,
  CUSTOMER_SYSTEM_INSTRUCTIONS,
  ECOM_RUNTIME_BASE,
  GUEST_MCP_PROVIDERS,
  GUEST_SYSTEM_INSTRUCTIONS,
  OPS_DOMAIN_REQUIRED_PERMISSIONS,
  OPS_DOMAIN_TO_MCP_PROVIDERS,
  OPS_ORDERS_WRITE_SCOPE,
  OPS_SUPPORT_READ_SCOPE,
  OPS_SYSTEM_INSTRUCTIONS,
  OPS_UNIFIED_SYSTEM_INSTRUCTIONS,
  resolveOpsProvidersForScopes,
  type OpsChatDomain,
  type UpstreamRuntimeAttributeValue,
  type UpstreamRuntimeContext,
} from '../../domain/types/ai-assistant.types.js';
import type {
  AiApproveRequestDto,
  AiChatRequestDto,
  AiHistoryQueryDto,
  AiStopRequestDto,
  AiStreamReconnectQueryDto,
} from '../../presentation/dtos/ai-chat.dto.js';
import {
  CUSTOMER_COMMERCE_PORT,
  type ICustomerCommercePort,
} from '../ports/customer-commerce.port.js';
import {
  MCP_USER_PERMISSION_PORT,
  type IMcpUserPermissionPort,
} from '../ports/mcp-user-permission.port.js';
import {
  AgentProxyService,
  type StopTurnResult,
} from './agent-proxy.service.js';
import { AiChatSessionService } from './ai-chat-session.service.js';
import { AiSessionOwnershipService } from './ai-session-ownership.service.js';
import { DelegationTokenService } from './delegation-token.service.js';

@Injectable()
export class AiChatService {
  constructor(
    private readonly delegationTokenService: DelegationTokenService,
    private readonly agentProxy: AgentProxyService,
    private readonly sessionOwnership: AiSessionOwnershipService,
    @Inject(MCP_USER_PERMISSION_PORT)
    private readonly userPermissionPort: IMcpUserPermissionPort,
    @Inject(CUSTOMER_COMMERCE_PORT)
    private readonly customerCommercePort: ICustomerCommercePort,
    private readonly config: ConfigService,
    @Optional()
    private readonly chatSessionService?: AiChatSessionService,
  ) {}

  async streamGuestChat(
    dto: AiChatRequestDto,
    res: Response,
    guestOwnerKey: string,
  ): Promise<void> {
    if (dto.sessionId) {
      await this.sessionOwnership.claimIfUnownedOrVerify(
        dto.sessionId,
        guestOwnerKey,
      );
    }
    await this.agentProxy.streamChat(
      {
        ...dto,
        sessionType: dto.sessionType ?? 'single',
        allowedProviders: GUEST_MCP_PROVIDERS,
        runtimeContext: this.buildRuntimeContext(
          'storefront-guest',
          GUEST_SYSTEM_INSTRUCTIONS,
        ),
      },
      undefined,
      res,
      (sid) => this.sessionOwnership.bindSessionOwner(sid, guestOwnerKey),
    );
  }

  async stopGuestTurn(
    dto: AiStopRequestDto,
    guestOwnerKey: string,
  ): Promise<StopTurnResult> {
    await this.sessionOwnership.assertOwner(dto.sessionId, guestOwnerKey);
    return this.agentProxy.stopTurn(dto);
  }

  async reconnectGuestStream(
    query: AiStreamReconnectQueryDto,
    res: Response,
    guestOwnerKey: string,
  ): Promise<void> {
    await this.sessionOwnership.assertOwner(query.sessionId, guestOwnerKey);
    await this.agentProxy.reconnectStream(
      { sessionId: query.sessionId, messageId: query.messageId },
      undefined,
      res,
    );
  }

  async streamCustomerChat(
    userId: string,
    dto: AiChatRequestDto,
    res: Response,
  ): Promise<void> {
    if (dto.sessionId) {
      await this.sessionOwnership.claimIfUnownedOrVerify(
        dto.sessionId,
        userId,
        AiChatScope.CUSTOMER,
      );
    }
    const token = await this.delegationTokenService.mintToken(
      userId,
      CUSTOMER_DELEGATION_SCOPES,
    );
    const cartItemCount = await this.safeReadCartItemCount(userId);
    await this.agentProxy.streamChat(
      {
        ...dto,
        sessionType: dto.sessionType ?? 'single',
        allowedProviders: CUSTOMER_MCP_PROVIDERS,
        runtimeContext: this.buildRuntimeContext(
          'storefront-customer',
          CUSTOMER_SYSTEM_INSTRUCTIONS,
          cartItemCount !== undefined ? { cartItemCount } : undefined,
        ),
      },
      token,
      res,
      this.createSessionBinder({
        userId,
        scope: AiChatScope.CUSTOMER,
        prompt: dto.prompt,
      }),
    );
  }

  async approveCustomerAction(
    userId: string,
    dto: AiApproveRequestDto,
    res: Response,
  ): Promise<void> {
    const token = await this.mintCustomerTokenForOwnedSession(
      userId,
      dto.sessionId,
    );
    await this.agentProxy.streamApprove(dto, token, res);
  }

  async stopCustomerTurn(
    userId: string,
    dto: AiStopRequestDto,
  ): Promise<StopTurnResult> {
    const token = await this.mintCustomerTokenForOwnedSession(
      userId,
      dto.sessionId,
    );
    return this.agentProxy.stopTurn(dto, token);
  }

  async reconnectCustomerStream(
    userId: string,
    query: AiStreamReconnectQueryDto,
    res: Response,
  ): Promise<void> {
    const token = await this.mintCustomerTokenForOwnedSession(
      userId,
      query.sessionId,
    );
    await this.agentProxy.reconnectStream(
      { sessionId: query.sessionId, messageId: query.messageId },
      token,
      res,
    );
  }

  async getCustomerHistory(
    userId: string,
    query: AiHistoryQueryDto,
  ): Promise<unknown> {
    const token = await this.mintCustomerTokenForOwnedSession(
      userId,
      query.sessionId,
    );
    return this.agentProxy.getHistory(
      {
        sessionId: query.sessionId,
        ...(query.limit !== undefined ? { limit: String(query.limit) } : {}),
      },
      token,
    );
  }

  async streamOpsChat(
    domain: OpsChatDomain,
    userId: string,
    dto: AiChatRequestDto,
    res: Response,
  ): Promise<void> {
    if (dto.sessionId) {
      await this.sessionOwnership.claimIfUnownedOrVerify(
        dto.sessionId,
        userId,
        AiChatScope.ADMIN,
      );
    }
    const scopes: string[] = [OPS_DOMAIN_REQUIRED_PERMISSIONS[domain].scope];
    if (
      domain === 'ops-orders' &&
      (await this.userPermissionPort.hasAllPermissions(userId, [
        Permission.ORDERS_CANCEL,
      ]))
    ) {
      scopes.push(OPS_ORDERS_WRITE_SCOPE);
    }
    if (
      (domain === 'ops-orders' || domain === 'ops-analytics') &&
      (await this.userPermissionPort.hasAllPermissions(userId, [
        Permission.SUPPORT_READ,
      ]))
    ) {
      scopes.push(OPS_SUPPORT_READ_SCOPE);
    }
    const token = await this.delegationTokenService.mintToken(userId, scopes);
    const opsComplexModel = this.getOpsComplexModel();
    await this.agentProxy.streamChat(
      {
        ...dto,
        sessionType: dto.sessionType ?? 'single',
        allowedProviders: OPS_DOMAIN_TO_MCP_PROVIDERS[domain],
        runtimeContext: this.buildRuntimeContext(
          domain,
          OPS_SYSTEM_INSTRUCTIONS[domain],
        ),
        ...(domain === 'ops-analytics'
          ? {
              enableCriticReflection: true,
              ...(opsComplexModel ? { model: opsComplexModel } : {}),
            }
          : {}),
      },
      token,
      res,
      this.createSessionBinder({
        userId,
        scope: AiChatScope.ADMIN,
        domain,
        prompt: dto.prompt,
      }),
    );
  }

  async streamAllOpsChat(
    userId: string,
    dto: AiChatRequestDto,
    res: Response,
  ): Promise<void> {
    if (dto.sessionId) {
      await this.sessionOwnership.claimIfUnownedOrVerify(
        dto.sessionId,
        userId,
        AiChatScope.ADMIN,
      );
    }
    const scopes = await this.userPermissionPort.getGrantedOpsScopes(userId);
    const allowedProviders = resolveOpsProvidersForScopes(scopes);
    if (allowedProviders.length === 0) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE,
        'No operational permissions granted',
      );
    }

    const token = await this.delegationTokenService.mintToken(userId, scopes);
    const opsComplexModel = this.getOpsComplexModel();
    await this.agentProxy.streamChat(
      {
        ...dto,
        sessionType: dto.sessionType ?? 'single',
        allowedProviders,
        runtimeContext: this.buildRuntimeContext(
          'ops-all',
          OPS_UNIFIED_SYSTEM_INSTRUCTIONS,
          { grantedDomains: allowedProviders.join(',') },
        ),
        enableCriticReflection: true,
        ...(opsComplexModel ? { model: opsComplexModel } : {}),
      },
      token,
      res,
      this.createSessionBinder({
        userId,
        scope: AiChatScope.ADMIN,
        domain: 'ops-all',
        prompt: dto.prompt,
      }),
    );
  }

  async approveOpsAction(
    userId: string,
    dto: AiApproveRequestDto,
    res: Response,
  ): Promise<void> {
    const token = await this.mintOpsTokenForOwnedSession(userId, dto.sessionId);
    await this.agentProxy.streamApprove(dto, token, res);
  }

  async stopOpsTurn(
    userId: string,
    dto: AiStopRequestDto,
  ): Promise<StopTurnResult> {
    const token = await this.mintOpsTokenForOwnedSession(userId, dto.sessionId);
    return this.agentProxy.stopTurn(dto, token);
  }

  async reconnectOpsStream(
    userId: string,
    query: AiStreamReconnectQueryDto,
    res: Response,
  ): Promise<void> {
    const token = await this.mintOpsTokenForOwnedSession(
      userId,
      query.sessionId,
    );
    await this.agentProxy.reconnectStream(
      { sessionId: query.sessionId, messageId: query.messageId },
      token,
      res,
    );
  }

  async getOpsHistory(
    userId: string,
    query: AiHistoryQueryDto,
  ): Promise<unknown> {
    const token = await this.mintOpsTokenForOwnedSession(
      userId,
      query.sessionId,
    );
    return this.agentProxy.getHistory(
      {
        sessionId: query.sessionId,
        ...(query.limit !== undefined ? { limit: String(query.limit) } : {}),
      },
      token,
    );
  }

  private createSessionBinder(
    params: Omit<RecordAiChatTurnInput, 'sessionId'>,
  ): (sessionId: string) => Promise<void> {
    return async (sessionId) => {
      await this.sessionOwnership.bindSessionOwner(
        sessionId,
        params.userId,
        params.scope,
      );
      await this.chatSessionService?.recordTurn({ ...params, sessionId });
    };
  }

  private async mintCustomerTokenForOwnedSession(
    userId: string,
    sessionId: string,
  ): Promise<string> {
    await this.sessionOwnership.assertOwner(
      sessionId,
      userId,
      AiChatScope.CUSTOMER,
    );
    return this.delegationTokenService.mintToken(
      userId,
      CUSTOMER_DELEGATION_SCOPES,
    );
  }

  private async mintOpsTokenForOwnedSession(
    userId: string,
    sessionId: string,
  ): Promise<string> {
    const scopes = await this.userPermissionPort.getGrantedOpsScopes(userId);
    if (scopes.length === 0) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE,
        'No operational permissions granted',
      );
    }
    await this.sessionOwnership.assertOwner(
      sessionId,
      userId,
      AiChatScope.ADMIN,
    );
    return this.delegationTokenService.mintToken(userId, scopes);
  }

  private getOpsComplexModel(): string | undefined {
    const model = this.config.get<string>('AGENT_OPS_COMPLEX_MODEL')?.trim();
    return model || undefined;
  }

  private async safeReadCartItemCount(
    userId: string,
  ): Promise<number | undefined> {
    try {
      const cart = await this.customerCommercePort.getCart(userId);
      return cart.quantityCount;
    } catch {
      return undefined;
    }
  }

  private buildRuntimeContext(
    channel: string,
    systemInstructions: string,
    extraAttributes?: Record<string, UpstreamRuntimeAttributeValue>,
  ): UpstreamRuntimeContext {
    return {
      timezone: ECOM_RUNTIME_BASE.timezone,
      locale: ECOM_RUNTIME_BASE.locale,
      systemInstructions,
      attributes: {
        currency: ECOM_RUNTIME_BASE.currency,
        channel,
        ...extraAttributes,
      },
    };
  }
}
