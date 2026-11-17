import { registerAs, type ConfigType } from '@nestjs/config';

/**
 * Settings for signing in with Facebook (Meta for Developers).
 * Requires App ID and App Secret to verify user access tokens via Meta Graph API /debug_token.
 */
export const facebookConfig = registerAs('facebook', () => ({
  appId: process.env.FACEBOOK_APP_ID ?? '',
  appSecret: process.env.FACEBOOK_APP_SECRET ?? '',
  graphVersion: process.env.FACEBOOK_GRAPH_VERSION ?? 'v21.0',
}));

export type FacebookConfig = ConfigType<typeof facebookConfig>;
