import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { AiAssistantErrorCodes, HashUtil, Permission } from '@/core/index.js';
import {
  MCP_USER_PERMISSION_PORT,
  type IMcpUserPermissionPort,
} from '../../application/ports/mcp-user-permission.port.js';
import { DelegationTokenService } from '../../application/services/delegation-token.service.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';
import {
  OPS_DOMAIN_REQUIRED_PERMISSIONS,
  OPS_ORDERS_WRITE_SCOPE,
  OPS_SUPPORT_READ_SCOPE,
  type McpDomain,
} from '../../domain/types/ai-assistant.types.js';

export interface McpAuthContext {
  domain: McpDomain;
  userId?: string;
  canWriteOrders?: boolean;
  canReadSupport?: boolean;
}

export interface McpAuthenticatedRequest extends Request {
  mcpAuth?: McpAuthContext;
}

const VALID_MCP_DOMAINS = new Set<string>([
  'guest',
  'customer',
  'ops-orders',
  'ops-inventory',
  'ops-analytics',
]);

const CUSTOMER_REQUIRED_SCOPES = [
  'catalog:read',
  'cart:write',
  'order:read',
] as const;

const BEARER_HEADER_PATTERN = /^Bearer\s+(.+)$/i;

@Injectable()
export class InternalMcpGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService,
    private readonly delegationTokenService: DelegationTokenService,
    @Inject(MCP_USER_PERMISSION_PORT)
    private readonly userPermissionPort: IMcpUserPermissionPort,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<McpAuthenticatedRequest>();

    this.assertValidInternalApiKey(request);
    const domain = this.parseDomain(request.params?.domain);

    if (domain === 'guest') {
      request.mcpAuth = { domain };
      return true;
    }

    const token = this.extractBearerToken(request);
    if (domain === 'customer') {
      const claims = await this.delegationTokenService.verifyToken(
        token,
        CUSTOMER_REQUIRED_SCOPES,
      );
      request.mcpAuth = { domain, userId: claims.sub };
      return true;
    }

    const opsRule = OPS_DOMAIN_REQUIRED_PERMISSIONS[domain];
    const claims = await this.delegationTokenService.verifyToken(token, [
      opsRule.scope,
    ]);
    const allowed = await this.userPermissionPort.hasAllPermissions(
      claims.sub,
      opsRule.permissions,
    );
    if (!allowed) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE,
        `User lacks live RBAC permission for ${domain}`,
      );
    }

    const tokenScopes = new Set(
      (claims.scope ?? '')
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean),
    );

    let canWriteOrders = false;
    if (domain === 'ops-orders' && tokenScopes.has(OPS_ORDERS_WRITE_SCOPE)) {
      canWriteOrders = await this.userPermissionPort.hasAllPermissions(
        claims.sub,
        [Permission.ORDERS_CANCEL],
      );
    }

    let canReadSupport = false;
    if (
      (domain === 'ops-orders' || domain === 'ops-analytics') &&
      tokenScopes.has(OPS_SUPPORT_READ_SCOPE)
    ) {
      canReadSupport = await this.userPermissionPort.hasAllPermissions(
        claims.sub,
        [Permission.SUPPORT_READ],
      );
    }

    request.mcpAuth = {
      domain,
      userId: claims.sub,
      ...(canWriteOrders ? { canWriteOrders: true } : {}),
      ...(canReadSupport ? { canReadSupport: true } : {}),
    };
    return true;
  }

  private assertValidInternalApiKey(request: Request): void {
    const expectedCurrent = this.config
      .get<string>('MCP_SERVER_INTERNAL_API_KEY')
      ?.trim();
    const expectedNext = this.config
      .get<string>('MCP_SERVER_INTERNAL_API_KEY_NEXT')
      ?.trim();

    if (!expectedCurrent && !expectedNext) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.NOT_CONFIGURED,
        'MCP_SERVER_INTERNAL_API_KEY is not configured',
      );
    }

    const rawHeader = request.headers['x-internal-api-key'];
    const provided = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (!provided) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.INVALID_INTERNAL_API_KEY,
      );
    }

    const matchesCurrent = expectedCurrent
      ? HashUtil.timingSafeEqual(expectedCurrent, provided)
      : false;
    const matchesNext = expectedNext
      ? HashUtil.timingSafeEqual(expectedNext, provided)
      : false;

    if (!matchesCurrent && !matchesNext) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.INVALID_INTERNAL_API_KEY,
      );
    }
  }

  private parseDomain(raw: string | string[] | undefined): McpDomain {
    const domain = Array.isArray(raw) ? raw[0] : raw;
    if (!domain || !VALID_MCP_DOMAINS.has(domain)) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.UNSUPPORTED_MCP_DOMAIN,
        `Unsupported MCP domain: ${String(domain ?? '')}`,
      );
    }
    return domain as McpDomain;
  }

  private extractBearerToken(request: Request): string {
    const header = request.headers['authorization'];
    const value = Array.isArray(header) ? header[0] : header;
    const match = value ? BEARER_HEADER_PATTERN.exec(value) : null;
    const token = match?.[1]?.trim();
    if (!token) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.INVALID_DELEGATION_TOKEN,
        'Missing or invalid Bearer delegation token',
      );
    }
    return token;
  }
}
