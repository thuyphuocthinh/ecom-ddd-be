import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { SignJWT } from 'jose';
import { AiAssistantErrorCodes } from '@/core/index.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';
import {
  AGENT_ACTOR_ID,
  CUSTOMER_DELEGATION_SCOPES,
  ECOM_DELEGATION_ISSUER,
  ECOM_MCP_AUDIENCE,
} from '../../domain/types/ai-assistant.types.js';
import { DelegationTokenService } from './delegation-token.service.js';

function createConfig(
  values: Record<string, string | undefined>,
): ConfigService {
  return {
    get: vi.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

describe('DelegationTokenService', () => {
  const secret = 'test-delegation-secret-at-least-32-chars';
  let service: DelegationTokenService;

  beforeEach(() => {
    service = new DelegationTokenService(
      createConfig({
        NODE_ENV: 'test',
        AI_DELEGATION_JWT_SECRET: secret,
        JWT_ACCESS_SECRET: 'user-jwt-secret-should-not-match-32-chars',
      }),
    );
  });

  it('mints and verifies a scoped delegation token with expected RFC 8693 claims', async () => {
    const token = await service.mintToken(
      'user-123',
      CUSTOMER_DELEGATION_SCOPES,
    );
    const claims = await service.verifyToken(token, [
      'cart:write',
      'order:read',
    ]);

    expect(claims.sub).toBe('user-123');
    expect(claims.aud).toBe(ECOM_MCP_AUDIENCE);
    expect(claims.iss).toBe(ECOM_DELEGATION_ISSUER);
    expect(claims.act).toEqual({ sub: AGENT_ACTOR_ID });
    expect(claims.jti).toMatch(/^[a-f0-9]{32}$/);
    expect(claims.scope).toContain('checkout:prepare');
    expect((claims.exp ?? 0) - (claims.iat ?? 0)).toBe(300);
  });

  it('rejects minting when userId is blank', async () => {
    await expect(
      service.mintToken('   ', ['catalog:read']),
    ).rejects.toMatchObject({
      code: AiAssistantErrorCodes.INVALID_DELEGATION_TOKEN.code,
      status: AiAssistantErrorCodes.INVALID_DELEGATION_TOKEN.status,
    });
  });

  it('rejects a raw User JWT signed with JWT_ACCESS_SECRET (wrong key and audience)', async () => {
    const userJwt = await new SignJWT({ role: 'CUSTOMER' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-123')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(
        new TextEncoder().encode('user-jwt-secret-should-not-match-32-chars'),
      );

    await expect(service.verifyToken(userJwt)).rejects.toMatchObject({
      code: AiAssistantErrorCodes.INVALID_DELEGATION_TOKEN.code,
      status: AiAssistantErrorCodes.INVALID_DELEGATION_TOKEN.status,
    });
  });

  it('rejects a token with wrong audience even if signed with the delegation secret', async () => {
    const wrongAudToken = await new SignJWT({ scope: 'ops:analytics:read' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('admin-1')
      .setIssuer(ECOM_DELEGATION_ISSUER)
      .setAudience('ecom-rest-api')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode(secret));

    await expect(service.verifyToken(wrongAudToken)).rejects.toBeInstanceOf(
      AiAssistantDomainException,
    );
  });

  it('rejects expired delegation tokens with AI-005', async () => {
    const expired = await new SignJWT({ scope: 'cart:write' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-1')
      .setIssuer(ECOM_DELEGATION_ISSUER)
      .setAudience(ECOM_MCP_AUDIENCE)
      .setIssuedAt(Math.floor(Date.now() / 1000) - 600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(new TextEncoder().encode(secret));

    await expect(service.verifyToken(expired)).rejects.toMatchObject({
      code: AiAssistantErrorCodes.INVALID_DELEGATION_TOKEN.code,
    });
  });

  it('rejects token missing required scope with AI-006', async () => {
    const token = await service.mintToken('user-1', [
      'catalog:read',
      'cart:write',
    ]);

    await expect(
      service.verifyToken(token, ['ops:analytics:read']),
    ).rejects.toMatchObject({
      code: AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE.code,
      status: AiAssistantErrorCodes.INSUFFICIENT_DELEGATION_SCOPE.status,
      details: { missingScopes: ['ops:analytics:read'] },
    });
  });

  it('throws AI-001 NOT_CONFIGURED in production when AI_DELEGATION_JWT_SECRET is missing', () => {
    expect(
      () =>
        new DelegationTokenService(
          createConfig({
            NODE_ENV: 'production',
            JWT_ACCESS_SECRET: 'fallback-should-not-be-used',
          }),
        ),
    ).toThrowError(AiAssistantDomainException);

    try {
      new DelegationTokenService(createConfig({ NODE_ENV: 'production' }));
    } catch (err) {
      expect((err as AiAssistantDomainException).code).toBe(
        AiAssistantErrorCodes.NOT_CONFIGURED.code,
      );
    }
  });

  it('rejects a token with wrong issuer even if signed with the delegation secret', async () => {
    const wrongIssToken = await new SignJWT({ scope: 'cart:write' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-1')
      .setIssuer('other-issuer')
      .setAudience(ECOM_MCP_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode(secret));

    await expect(service.verifyToken(wrongIssToken)).rejects.toMatchObject({
      code: AiAssistantErrorCodes.INVALID_DELEGATION_TOKEN.code,
    });
  });

  it('produces a unique jti on each re-minted token for the same user (HITL refresh)', async () => {
    const first = await service.mintToken('user-1', CUSTOMER_DELEGATION_SCOPES);
    const second = await service.mintToken(
      'user-1',
      CUSTOMER_DELEGATION_SCOPES,
    );

    expect(first).not.toBe(second);
    const claims1 = await service.verifyToken(first);
    const claims2 = await service.verifyToken(second);
    expect(claims1.jti).not.toBe(claims2.jti);
  });
});
