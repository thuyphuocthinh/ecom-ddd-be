import { describe, it, expect, afterEach } from 'vitest';
import { facebookConfig } from './facebook.config.js';

describe('facebookConfig', () => {
  const origAppId = process.env.FACEBOOK_APP_ID;
  const origAppSecret = process.env.FACEBOOK_APP_SECRET;
  const origGraphVersion = process.env.FACEBOOK_GRAPH_VERSION;
  const origRedirectUri = process.env.FACEBOOK_OAUTH_REDIRECT_URI;
  const origFrontendUrl = process.env.OAUTH_FRONTEND_URL;

  afterEach(() => {
    if (origAppId === undefined) delete process.env.FACEBOOK_APP_ID;
    else process.env.FACEBOOK_APP_ID = origAppId;

    if (origAppSecret === undefined) delete process.env.FACEBOOK_APP_SECRET;
    else process.env.FACEBOOK_APP_SECRET = origAppSecret;

    if (origGraphVersion === undefined)
      delete process.env.FACEBOOK_GRAPH_VERSION;
    else process.env.FACEBOOK_GRAPH_VERSION = origGraphVersion;

    if (origRedirectUri === undefined)
      delete process.env.FACEBOOK_OAUTH_REDIRECT_URI;
    else process.env.FACEBOOK_OAUTH_REDIRECT_URI = origRedirectUri;

    if (origFrontendUrl === undefined) delete process.env.OAUTH_FRONTEND_URL;
    else process.env.OAUTH_FRONTEND_URL = origFrontendUrl;
  });

  it('reads appId, appSecret and graphVersion from environment', () => {
    process.env.FACEBOOK_APP_ID = '1234567890';
    process.env.FACEBOOK_APP_SECRET = 'secret_abc_123';
    process.env.FACEBOOK_GRAPH_VERSION = 'v22.0';
    process.env.FACEBOOK_OAUTH_REDIRECT_URI =
      'https://api.ecom.vn/api/v1/auth/oauth/facebook/callback';
    process.env.OAUTH_FRONTEND_URL = 'https://ecom.vn/';

    const config = facebookConfig();
    expect(config.appId).toBe('1234567890');
    expect(config.appSecret).toBe('secret_abc_123');
    expect(config.graphVersion).toBe('v22.0');
    expect(config.oauthRedirectUri).toBe(
      'https://api.ecom.vn/api/v1/auth/oauth/facebook/callback',
    );
    expect(config.frontendUrl).toBe('https://ecom.vn');
  });

  it('uses default values when environment variables are not set', () => {
    delete process.env.FACEBOOK_APP_ID;
    delete process.env.FACEBOOK_APP_SECRET;
    delete process.env.FACEBOOK_GRAPH_VERSION;
    delete process.env.FACEBOOK_OAUTH_REDIRECT_URI;
    delete process.env.OAUTH_FRONTEND_URL;

    const config = facebookConfig();
    expect(config.appId).toBe('');
    expect(config.appSecret).toBe('');
    expect(config.graphVersion).toBe('v21.0');
    expect(config.oauthRedirectUri).toBe('');
    expect(config.frontendUrl).toBe('http://localhost:3000');
  });
});
