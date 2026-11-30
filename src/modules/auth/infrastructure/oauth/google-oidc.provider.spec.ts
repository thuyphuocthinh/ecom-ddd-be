import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { CredentialProvider } from '@prisma/client';
import { AuthErrorCodes } from '@/core/domain/exceptions/error-codes.js';
import type { GoogleConfig } from '../../google.config.js';
import type {
  GoogleIdentity,
  IGoogleTokenVerifier,
} from '../../domain/index.js';
import {
  GOOGLE_DISCOVERY_URL,
  GoogleOidcProvider,
} from './google-oidc.provider.js';

const CONFIG: GoogleConfig = {
  clientIds: ['web-123.apps.googleusercontent.com'],
  oidcClientId: 'web-123.apps.googleusercontent.com',
  oidcClientSecret: 'sec-google-123',
  oidcRedirectUri: 'http://localhost:3000/api/v1/auth/oauth/google/callback',
  frontendUrl: 'http://localhost:3000',
};

const DISCOVERY_DOC = {
  authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  token_endpoint: 'https://oauth2.googleapis.com/token',
  jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
};

const VERIFIED_IDENTITY: GoogleIdentity = {
  sub: 'google-sub-1',
  email: 'jane@example.com',
  emailVerified: true,
  name: 'Jane Doe',
  picture: 'https://lh3.googleusercontent.com/a/photo',
  nonce: 'nonce-123',
  expiresAt: new Date(Date.now() + 3600_000),
  tokenId: 'signed-token-id',
};

describe('GoogleOidcProvider', () => {
  const originalFetch = globalThis.fetch;
  let verifier: { verify: ReturnType<typeof vi.fn> };
  let provider: GoogleOidcProvider;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    verifier = { verify: vi.fn().mockResolvedValue(VERIFIED_IDENTITY) };
    provider = new GoogleOidcProvider(
      CONFIG,
      verifier as unknown as IGoogleTokenVerifier,
    );
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('reports configured only when clientId, secret and redirectUri are present', () => {
    expect(provider.isConfigured()).toBe(true);
    expect(
      new GoogleOidcProvider({
        ...CONFIG,
        oidcClientSecret: '',
      }).isConfigured(),
    ).toBe(false);
    expect(
      new GoogleOidcProvider({ ...CONFIG, oidcRedirectUri: '' }).isConfigured(),
    ).toBe(false);
  });

  it('builds OIDC authorize URL with PKCE S256, state, nonce, and openid scopes (AC-23)', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(DISCOVERY_DOC), { status: 200 }),
      );

    const rawUrl = await provider.buildAuthorizeUrl({
      state: 'st-1',
      nonce: 'nc-1',
      codeChallenge: 'ch-1',
    });

    const url = new URL(rawUrl);
    expect(`${url.origin}${url.pathname}`).toBe(
      DISCOVERY_DOC.authorization_endpoint,
    );
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('client_id')).toBe(CONFIG.oidcClientId);
    expect(url.searchParams.get('redirect_uri')).toBe(CONFIG.oidcRedirectUri);
    expect(url.searchParams.get('scope')).toBe('openid email profile');
    expect(url.searchParams.get('state')).toBe('st-1');
    expect(url.searchParams.get('nonce')).toBe('nc-1');
    expect(url.searchParams.get('code_challenge')).toBe('ch-1');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(globalThis.fetch).toHaveBeenCalledWith(
      GOOGLE_DISCOVERY_URL,
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('caches OIDC Discovery metadata across calls', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(DISCOVERY_DOC), { status: 200 }),
      );

    await provider.buildAuthorizeUrl({
      state: 's1',
      nonce: 'n1',
      codeChallenge: 'c1',
    });
    await provider.buildAuthorizeUrl({
      state: 's2',
      nonce: 'n2',
      codeChallenge: 'c2',
    });

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it('exchanges code via POST /token, verifies id_token + nonce, and returns ExternalIdentity (AC-24)', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(DISCOVERY_DOC), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id_token: 'raw-jwt' }), { status: 200 }),
      );

    const identity = await provider.exchangeCode({
      code: 'auth-code-1',
      codeVerifier: 'verifier-1',
      expectedNonce: 'nonce-123',
    });

    expect(identity).toEqual({
      provider: CredentialProvider.GOOGLE,
      providerUserId: 'google-sub-1',
      email: 'jane@example.com',
      emailVerified: true,
      displayName: 'Jane Doe',
      avatarUrl: 'https://lh3.googleusercontent.com/a/photo',
      conflictError: AuthErrorCodes.GOOGLE_ACCOUNT_CONFLICT,
      replayTokenId: 'signed-token-id',
      replayExpiresAt: VERIFIED_IDENTITY.expiresAt,
    });

    const tokenCall = (globalThis.fetch as ReturnType<typeof vi.fn>).mock
      .calls[1];
    expect(tokenCall[0]).toBe(DISCOVERY_DOC.token_endpoint);
    const params = new URLSearchParams(tokenCall[1].body as string);
    expect(params.get('grant_type')).toBe('authorization_code');
    expect(params.get('code')).toBe('auth-code-1');
    expect(params.get('client_id')).toBe(CONFIG.oidcClientId);
    expect(params.get('client_secret')).toBe(CONFIG.oidcClientSecret);
    expect(params.get('redirect_uri')).toBe(CONFIG.oidcRedirectUri);
    expect(params.get('code_verifier')).toBe('verifier-1');
  });

  it('rejects id_token with missing or mismatched nonce (AC-28)', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(DISCOVERY_DOC), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id_token: 'raw-jwt' }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id_token: 'raw-jwt' }), { status: 200 }),
      );

    verifier.verify.mockResolvedValueOnce({
      ...VERIFIED_IDENTITY,
      nonce: 'wrong',
    });
    await expect(
      provider.exchangeCode({
        code: 'c',
        codeVerifier: 'v',
        expectedNonce: 'nonce-123',
      }),
    ).rejects.toMatchObject({ code: AuthErrorCodes.INVALID_GOOGLE_TOKEN.code });

    verifier.verify.mockResolvedValueOnce({
      ...VERIFIED_IDENTITY,
      nonce: undefined,
    });
    await expect(
      provider.exchangeCode({
        code: 'c',
        codeVerifier: 'v',
        expectedNonce: 'nonce-123',
      }),
    ).rejects.toMatchObject({ code: AuthErrorCodes.INVALID_GOOGLE_TOKEN.code });
  });

  it('rejects unverified email with AUTH-015', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(DISCOVERY_DOC), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id_token: 'raw-jwt' }), { status: 200 }),
      );
    verifier.verify.mockResolvedValueOnce({
      ...VERIFIED_IDENTITY,
      emailVerified: false,
    });

    await expect(
      provider.exchangeCode({
        code: 'c',
        codeVerifier: 'v',
        expectedNonce: 'nonce-123',
      }),
    ).rejects.toMatchObject({
      code: AuthErrorCodes.GOOGLE_EMAIL_NOT_VERIFIED.code,
    });
  });

  it('rejects invalid_grant 4xx from token endpoint with AUTH-014', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(DISCOVERY_DOC), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'invalid_grant' }), {
          status: 400,
        }),
      );

    await expect(
      provider.exchangeCode({
        code: 'bad',
        codeVerifier: 'v',
        expectedNonce: 'nonce-123',
      }),
    ).rejects.toMatchObject({ code: AuthErrorCodes.INVALID_GOOGLE_TOKEN.code });
  });

  it('throws 503 when Discovery or token endpoint fails with network or 5xx (AC-31)', async () => {
    globalThis.fetch = vi.fn().mockRejectedValueOnce(new Error('ETIMEDOUT'));

    await expect(
      provider.buildAuthorizeUrl({
        state: 's',
        nonce: 'n',
        codeChallenge: 'c',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(DISCOVERY_DOC), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }));

    await expect(
      provider.exchangeCode({
        code: 'c',
        codeVerifier: 'v',
        expectedNonce: 'nonce-123',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
