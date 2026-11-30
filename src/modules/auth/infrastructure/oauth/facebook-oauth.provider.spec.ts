import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { CredentialProvider } from '@prisma/client';
import { AuthErrorCodes } from '@/core/domain/exceptions/error-codes.js';
import type { FacebookConfig } from '../../facebook.config.js';
import { FacebookOAuthProvider } from './facebook-oauth.provider.js';

const CONFIG: FacebookConfig = {
  appId: 'fb-app-123',
  appSecret: 'fb-secret-456',
  graphVersion: 'v21.0',
  oauthRedirectUri: 'http://localhost:3000/api/v1/auth/oauth/facebook/callback',
  frontendUrl: 'http://localhost:3000',
};

describe('FacebookOAuthProvider', () => {
  const originalFetch = globalThis.fetch;
  let provider: FacebookOAuthProvider;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    provider = new FacebookOAuthProvider(CONFIG);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('reports configured only when appId, appSecret and oauthRedirectUri are present', () => {
    expect(provider.isConfigured()).toBe(true);
    expect(
      new FacebookOAuthProvider({
        ...CONFIG,
        oauthRedirectUri: '',
      }).isConfigured(),
    ).toBe(false);
  });

  it('builds Facebook OAuth authorize URL with PKCE S256 and state (AC-23)', async () => {
    const rawUrl = await provider.buildAuthorizeUrl({
      state: 'fb-state',
      nonce: 'ignored',
      codeChallenge: 'fb-challenge',
    });

    const url = new URL(rawUrl);
    expect(`${url.origin}${url.pathname}`).toBe(
      'https://www.facebook.com/v21.0/dialog/oauth',
    );
    expect(url.searchParams.get('client_id')).toBe('fb-app-123');
    expect(url.searchParams.get('redirect_uri')).toBe(CONFIG.oauthRedirectUri);
    expect(url.searchParams.get('scope')).toBe('public_profile,email');
    expect(url.searchParams.get('state')).toBe('fb-state');
    expect(url.searchParams.get('code_challenge')).toBe('fb-challenge');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('exchanges code via POST oauth/access_token and reads profile via GET /me (AC-25)', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'fb-at-1' }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: '987654',
            name: 'Nguyen FB',
            email: 'FB.User@Example.com',
            picture: {
              data: { url: 'https://graph.facebook.com/987654/picture' },
            },
          }),
          { status: 200 },
        ),
      );

    const identity = await provider.exchangeCode({
      code: 'fb-code',
      codeVerifier: 'fb-verifier',
      expectedNonce: 'unused',
    });

    expect(identity).toEqual({
      provider: CredentialProvider.FACEBOOK,
      providerUserId: '987654',
      email: 'fb.user@example.com',
      emailVerified: true,
      fallbackEmail: 'fb_987654@facebook.ecom.vn',
      displayName: 'Nguyen FB',
      avatarUrl: 'https://graph.facebook.com/987654/picture',
      conflictError: AuthErrorCodes.FACEBOOK_ACCOUNT_CONFLICT,
    });

    const meCall = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[1];
    expect(meCall[1].headers).toEqual({ Authorization: 'Bearer fb-at-1' });
  });

  it('provides fallbackEmail when Meta /me does not include email (AC-25)', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'fb-at-1' }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: '555', name: 'Phone User' }), {
          status: 200,
        }),
      );

    const identity = await provider.exchangeCode({
      code: 'fb-code',
      codeVerifier: 'fb-verifier',
      expectedNonce: 'unused',
    });

    expect(identity.email).toBeUndefined();
    expect(identity.emailVerified).toBe(false);
    expect(identity.fallbackEmail).toBe('fb_555@facebook.ecom.vn');
  });

  it('rejects Graph API 4xx errors with AUTH-014 and 5xx/network with 503', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'Invalid code' } }), {
          status: 400,
        }),
      );

    await expect(
      provider.exchangeCode({
        code: 'bad',
        codeVerifier: 'v',
        expectedNonce: 'n',
      }),
    ).rejects.toMatchObject({
      code: AuthErrorCodes.INVALID_FACEBOOK_TOKEN.code,
    });

    globalThis.fetch = vi.fn().mockRejectedValueOnce(new Error('ECONNRESET'));

    await expect(
      provider.exchangeCode({
        code: 'bad',
        codeVerifier: 'v',
        expectedNonce: 'n',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
