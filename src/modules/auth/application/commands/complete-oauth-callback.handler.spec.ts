import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { CredentialProvider, UserRole, UserStatus } from '@prisma/client';
import { AuthErrorCodes } from '@/core/domain/exceptions/error-codes.js';
import {
  AuthDomainException,
  type IOAuthProviderRegistry,
} from '../../domain/index.js';
import type {
  GoogleTokenStore,
  OAuthStateStore,
} from '../../infrastructure/index.js';
import type { CustomerSessionService } from '../services/customer-session.service.js';
import type { SocialAccountResolver } from '../services/social-account-resolver.service.js';
import { CompleteOAuthCallbackCommand } from './complete-oauth-callback.command.js';
import { CompleteOAuthCallbackHandler } from './complete-oauth-callback.handler.js';

const CLIENT = { ip: '203.0.113.10', userAgent: 'Chrome' };
const TX = {
  provider: 'google' as const,
  state: 'expected-state',
  nonce: 'expected-nonce',
  codeVerifier: 'expected-verifier',
  deviceId: '550e8400-e29b-41d4-a716-446655440000',
};
const EXTERNAL_IDENTITY = {
  provider: CredentialProvider.GOOGLE,
  providerUserId: 'sub-1',
  email: 'user@example.com',
  emailVerified: true,
  conflictError: AuthErrorCodes.GOOGLE_ACCOUNT_CONFLICT,
  replayTokenId: 'tok-id-1',
  replayExpiresAt: new Date(Date.now() + 600_000),
};

describe('CompleteOAuthCallbackHandler', () => {
  let provider: {
    frontendUrl: string;
    isConfigured: ReturnType<typeof vi.fn>;
    exchangeCode: ReturnType<typeof vi.fn>;
  };
  let registry: { get: ReturnType<typeof vi.fn> };
  let stateStore: {
    consumeTransaction: ReturnType<typeof vi.fn>;
    saveExchangeCode: ReturnType<typeof vi.fn>;
  };
  let googleTokens: {
    claim: ReturnType<typeof vi.fn>;
    release: ReturnType<typeof vi.fn>;
  };
  let resolver: { resolve: ReturnType<typeof vi.fn> };
  let customerSessions: { issue: ReturnType<typeof vi.fn> };
  let handler: CompleteOAuthCallbackHandler;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    provider = {
      frontendUrl: 'http://localhost:3000',
      isConfigured: vi.fn().mockReturnValue(true),
      exchangeCode: vi.fn().mockResolvedValue(EXTERNAL_IDENTITY),
    };
    registry = { get: vi.fn().mockReturnValue(provider) };
    stateStore = {
      consumeTransaction: vi.fn().mockResolvedValue(TX),
      saveExchangeCode: vi.fn().mockResolvedValue(undefined),
    };
    googleTokens = {
      claim: vi.fn().mockResolvedValue(true),
      release: vi.fn().mockResolvedValue(undefined),
    };
    resolver = {
      resolve: vi.fn().mockResolvedValue({
        user: { id: 'u1', role: UserRole.CUSTOMER, status: UserStatus.ACTIVE },
        isNewUser: true,
      }),
    };
    customerSessions = {
      issue: vi
        .fn()
        .mockResolvedValue({ accessToken: 'at-1', refreshToken: 'rt-1' }),
    };

    handler = new CompleteOAuthCallbackHandler(
      registry as unknown as IOAuthProviderRegistry,
      stateStore as unknown as OAuthStateStore,
      googleTokens as unknown as GoogleTokenStore,
      resolver as unknown as SocialAccountResolver,
      customerSessions as unknown as CustomerSessionService,
    );
  });

  const run = (overrides: Partial<CompleteOAuthCallbackCommand> = {}) =>
    handler.execute(
      new CompleteOAuthCallbackCommand(
        overrides.provider ?? 'google',
        'code' in overrides ? overrides.code : 'auth-code',
        'state' in overrides ? overrides.state : TX.state,
        overrides.error,
        'txId' in overrides ? overrides.txId : 'tx-id-1',
        CLIENT,
      ),
    );

  it('completes OIDC callback, saves exchange code, and redirects to FE /auth/callback?code=... (AC-24)', async () => {
    const res = await run();

    expect(provider.exchangeCode).toHaveBeenCalledWith({
      code: 'auth-code',
      codeVerifier: TX.codeVerifier,
      expectedNonce: TX.nonce,
    });
    expect(googleTokens.claim).toHaveBeenCalledWith(
      EXTERNAL_IDENTITY.replayTokenId,
      EXTERNAL_IDENTITY.replayExpiresAt,
    );
    expect(customerSessions.issue).toHaveBeenCalledWith({
      user: { id: 'u1', role: UserRole.CUSTOMER, status: UserStatus.ACTIVE },
      client: { ...CLIENT, deviceId: TX.deviceId },
      isNewRegistration: true,
    });
    const [exchangeCode, saved] = stateStore.saveExchangeCode.mock.calls[0];
    expect(saved).toEqual({
      accessToken: 'at-1',
      refreshToken: 'rt-1',
      isNewUser: true,
    });
    expect(res.redirectUrl).toBe(
      `http://localhost:3000/auth/callback?code=${encodeURIComponent(exchangeCode)}`,
    );
  });

  it('redirects with oauth_denied when provider returns ?error=access_denied (AC-29)', async () => {
    const res = await run({ error: 'access_denied', code: undefined });

    expect(res.redirectUrl).toBe(
      'http://localhost:3000/auth/callback?error=oauth_denied',
    );
    expect(provider.exchangeCode).not.toHaveBeenCalled();
  });

  it('blocks missing cookie, expired tx, state mismatch, and cross-provider callback (AC-27)', async () => {
    await expect(run({ txId: undefined })).resolves.toEqual({
      redirectUrl:
        'http://localhost:3000/auth/callback?error=oauth_invalid_state',
    });

    stateStore.consumeTransaction.mockResolvedValueOnce(null);
    await expect(run()).resolves.toEqual({
      redirectUrl:
        'http://localhost:3000/auth/callback?error=oauth_invalid_state',
    });

    await expect(run({ state: 'tampered-state' })).resolves.toEqual({
      redirectUrl:
        'http://localhost:3000/auth/callback?error=oauth_invalid_state',
    });

    stateStore.consumeTransaction.mockResolvedValueOnce({
      ...TX,
      provider: 'facebook',
    });
    await expect(run({ provider: 'google' })).resolves.toEqual({
      redirectUrl:
        'http://localhost:3000/auth/callback?error=oauth_invalid_state',
    });

    expect(provider.exchangeCode).not.toHaveBeenCalled();
  });

  it('redirects with oauth_invalid_token when replay check fails (AC-24)', async () => {
    googleTokens.claim.mockResolvedValueOnce(false);

    const res = await run();
    expect(res.redirectUrl).toBe(
      'http://localhost:3000/auth/callback?error=oauth_invalid_token',
    );
    expect(resolver.resolve).not.toHaveBeenCalled();
  });

  it('releases claimed Google replay token when DB throws unexpected error (AC-31)', async () => {
    resolver.resolve.mockRejectedValueOnce(new Error('DB connection lost'));

    const res = await run();
    expect(res.redirectUrl).toBe(
      'http://localhost:3000/auth/callback?error=oauth_unavailable',
    );
    expect(googleTokens.release).toHaveBeenCalledWith(
      EXTERNAL_IDENTITY.replayTokenId,
    );
  });

  it.each([
    [AuthErrorCodes.GOOGLE_EMAIL_NOT_VERIFIED, 'oauth_email_unverified'],
    [AuthErrorCodes.GOOGLE_ACCOUNT_CONFLICT, 'oauth_account_conflict'],
    [AuthErrorCodes.FACEBOOK_ACCOUNT_CONFLICT, 'oauth_account_conflict'],
    [AuthErrorCodes.ACCOUNT_SUSPENDED, 'oauth_account_suspended'],
    [AuthErrorCodes.INVALID_GOOGLE_TOKEN, 'oauth_invalid_token'],
  ])(
    'maps %j cleanly without leaking sensitive data (AC-29)',
    async (errCode, expected) => {
      provider.exchangeCode.mockRejectedValueOnce(
        new AuthDomainException(errCode),
      );

      const res = await run();
      expect(res.redirectUrl).toBe(
        `http://localhost:3000/auth/callback?error=${expected}`,
      );
    },
  );

  it('redirects with oauth_unavailable when Redis fails during tx lookup (AC-31)', async () => {
    stateStore.consumeTransaction.mockRejectedValueOnce(
      new ServiceUnavailableException(),
    );

    const res = await run();
    expect(res.redirectUrl).toBe(
      'http://localhost:3000/auth/callback?error=oauth_unavailable',
    );
  });

  it('throws 503 AUTH-018 when provider is not configured (AC-30)', async () => {
    provider.isConfigured.mockReturnValue(false);

    await expect(run()).rejects.toMatchObject({
      code: AuthErrorCodes.GOOGLE_NOT_CONFIGURED.code,
    });
  });
});
