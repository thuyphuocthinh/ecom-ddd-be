import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { jwtVerify, SignJWT } from 'jose';
import { AiAssistantErrorCodes, HashUtil } from '@/core/index.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';
import {
  AGENT_ACTOR_ID,
  DELEGATION_TOKEN_TTL_SECONDS,
  ECOM_DELEGATION_ISSUER,
  ECOM_MCP_AUDIENCE,
  type DelegationClaims,
} from '../../domain/types/ai-assistant.types.js';

/**
 * Mints and verifies short-lived RFC 8693-style Scoped Delegation Tokens
 * for `agent-core` -> `/internal/mcp/*` tool calls. Rejects raw User JWTs.
 */
@Injectable()
export class DelegationTokenService {
  private readonly signingKey: Uint8Array;

  constructor(private readonly config: ConfigService) {
    this.signingKey = this.resolveSigningKey();
  }

  async mintToken(userId: string, scopes: readonly string[]): Promise<string> {
    if (!userId.trim()) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.INVALID_DELEGATION_TOKEN,
        'Missing subject for delegation token',
      );
    }

    return new SignJWT({
      scope: scopes.join(' '),
      act: { sub: AGENT_ACTOR_ID },
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(userId)
      .setIssuer(ECOM_DELEGATION_ISSUER)
      .setAudience(ECOM_MCP_AUDIENCE)
      .setJti(HashUtil.generateRandomToken(16))
      .setIssuedAt()
      .setExpirationTime(`${DELEGATION_TOKEN_TTL_SECONDS}s`)
      .sign(this.signingKey);
  }

  async verifyToken(
    token: string,
    requiredScopes: readonly string[] = [],
  ): Promise<DelegationClaims> {
    let payload: DelegationClaims;
    try {
      const verified = await jwtVerify(token, this.signingKey, {
        issuer: ECOM_DELEGATION_ISSUER,
        audience: ECOM_MCP_AUDIENCE,
      });
      payload = verified.payload as unknown as DelegationClaims;
    } catch {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.INVALID_DELEGATION_TOKEN,
      );
    }

    if (typeof payload.sub !== 'string' || !payload.sub.trim()) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.INVALID_DELEGATION_TOKEN,
        'Delegation token missing subject',
      );
    }

    if (requiredScopes.length > 0) {
      const granted = new Set(
        (payload.scope ?? '')
          .split(/\s+/)
          .map((s) => s.trim())
          .filter(Boolean),
      );
      const missing = requiredScopes.filter((scope) => !granted.has(scope));
      if (missing.length > 0) {
        throw new AiAssistantDomainException(
          AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE,
          { missingScopes: missing },
        );
      }
    }

    return payload;
  }

  private resolveSigningKey(): Uint8Array {
    const dedicated = this.config
      .get<string>('AI_DELEGATION_JWT_SECRET')
      ?.trim();
    if (dedicated) {
      return new TextEncoder().encode(dedicated);
    }

    // Never share the user JWT secret in production so a user JWT cannot forge an MCP token.
    const nodeEnv = this.config.get<string>('NODE_ENV');
    if (nodeEnv === 'production') {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.NOT_CONFIGURED,
        'AI_DELEGATION_JWT_SECRET must be configured in production',
      );
    }

    const fallbackBase =
      this.config.get<string>('JWT_ACCESS_SECRET') ??
      'dev-only-ai-delegation-secret-change-me';
    return new TextEncoder().encode(`${fallbackBase}:ecom-mcp-delegation`);
  }
}
