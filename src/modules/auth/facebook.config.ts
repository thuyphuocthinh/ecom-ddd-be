import { registerAs, type ConfigType } from '@nestjs/config';

/**
 * Settings for signing in with Facebook (Meta for Developers).
 * Requires App ID and App Secret to verify user access tokens via Meta Graph API /debug_token.
 */
export const facebookConfig = registerAs('facebook', () => ({
  appId: process.env.FACEBOOK_APP_ID?.trim() ?? '',
  appSecret: process.env.FACEBOOK_APP_SECRET?.trim() ?? '',
  graphVersion: process.env.FACEBOOK_GRAPH_VERSION?.trim() || 'v21.0',
  oauthRedirectUri: process.env.FACEBOOK_OAUTH_REDIRECT_URI?.trim() ?? '',
  frontendUrl: (
    process.env.OAUTH_FRONTEND_URL?.trim() || 'http://localhost:3000'
  ).replace(/\/+$/, ''),
}));

export type FacebookConfig = ConfigType<typeof facebookConfig>;
