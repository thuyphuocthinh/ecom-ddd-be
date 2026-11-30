import { describe, it, expect, afterEach } from 'vitest';
import { googleConfig, parseClientIds } from './google.config.js';

describe('parseClientIds', () => {
  it('splits on commas and trims', () => {
    expect(
      parseClientIds(
        'a.apps.googleusercontent.com , b.apps.googleusercontent.com',
      ),
    ).toEqual(['a.apps.googleusercontent.com', 'b.apps.googleusercontent.com']);
  });

  it('drops empty pieces', () => {
    expect(parseClientIds(',a, ,b,')).toEqual(['a', 'b']);
  });

  it.each([undefined, '', '   '])(
    'gives an empty list (feature off) for %j',
    (raw) => {
      expect(parseClientIds(raw)).toEqual([]);
    },
  );
});

describe('googleConfig', () => {
  const original = process.env.GOOGLE_CLIENT_IDS;
  const origOidcId = process.env.GOOGLE_OIDC_CLIENT_ID;
  const origOidcSecret = process.env.GOOGLE_OIDC_CLIENT_SECRET;
  const origOidcRedirect = process.env.GOOGLE_OIDC_REDIRECT_URI;
  const origFrontendUrl = process.env.OAUTH_FRONTEND_URL;

  afterEach(() => {
    if (original === undefined) delete process.env.GOOGLE_CLIENT_IDS;
    else process.env.GOOGLE_CLIENT_IDS = original;
    if (origOidcId === undefined) delete process.env.GOOGLE_OIDC_CLIENT_ID;
    else process.env.GOOGLE_OIDC_CLIENT_ID = origOidcId;
    if (origOidcSecret === undefined)
      delete process.env.GOOGLE_OIDC_CLIENT_SECRET;
    else process.env.GOOGLE_OIDC_CLIENT_SECRET = origOidcSecret;
    if (origOidcRedirect === undefined)
      delete process.env.GOOGLE_OIDC_REDIRECT_URI;
    else process.env.GOOGLE_OIDC_REDIRECT_URI = origOidcRedirect;
    if (origFrontendUrl === undefined) delete process.env.OAUTH_FRONTEND_URL;
    else process.env.OAUTH_FRONTEND_URL = origFrontendUrl;
  });

  it('reads GOOGLE_CLIENT_IDS when it is asked for, not when the file is loaded', () => {
    process.env.GOOGLE_CLIENT_IDS = 'x.apps.googleusercontent.com';

    expect(googleConfig().clientIds).toEqual(['x.apps.googleusercontent.com']);
  });

  it('falls back oidcClientId to first GOOGLE_CLIENT_IDS and defaults frontendUrl', () => {
    process.env.GOOGLE_CLIENT_IDS = 'x.apps.googleusercontent.com';
    delete process.env.GOOGLE_OIDC_CLIENT_ID;
    delete process.env.GOOGLE_OIDC_CLIENT_SECRET;
    delete process.env.GOOGLE_OIDC_REDIRECT_URI;
    delete process.env.OAUTH_FRONTEND_URL;

    expect(googleConfig()).toEqual({
      clientIds: ['x.apps.googleusercontent.com'],
      oidcClientId: 'x.apps.googleusercontent.com',
      oidcClientSecret: '',
      oidcRedirectUri: '',
      frontendUrl: 'http://localhost:3000',
    });
  });

  it('reads explicit OIDC web flow settings and strips trailing slashes from frontendUrl', () => {
    process.env.GOOGLE_OIDC_CLIENT_ID = 'web.apps.googleusercontent.com';
    process.env.GOOGLE_OIDC_CLIENT_SECRET = 'sec-123';
    process.env.GOOGLE_OIDC_REDIRECT_URI =
      'https://api.ecom.vn/api/v1/auth/oauth/google/callback';
    process.env.OAUTH_FRONTEND_URL = 'https://ecom.vn///';

    expect(googleConfig()).toMatchObject({
      oidcClientId: 'web.apps.googleusercontent.com',
      oidcClientSecret: 'sec-123',
      oidcRedirectUri: 'https://api.ecom.vn/api/v1/auth/oauth/google/callback',
      frontendUrl: 'https://ecom.vn',
    });
  });
});
