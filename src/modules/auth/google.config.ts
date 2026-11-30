import { registerAs, type ConfigType } from '@nestjs/config';

/** `a, b ,,c` becomes `['a', 'b', 'c']`; nothing set becomes an empty list. */
export function parseClientIds(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}

/**
 * Settings for signing in with Google. The only thing needed is the list of client ids this
 * server accepts tokens for (one per platform: web, Android, iOS). There is no client secret:
 * the ID token is checked with Google's public keys. No ids means the feature is off.
 *
 * When the OAuth 2.0 / OIDC Authorization Code flow is enabled for web, `oidcClientId`,
 * `oidcClientSecret` and `oidcRedirectUri` are used server-to-server at Google's /token endpoint.
 */
export const googleConfig = registerAs('google', () => {
  const clientIds = parseClientIds(process.env.GOOGLE_CLIENT_IDS);
  const oidcClientId =
    process.env.GOOGLE_OIDC_CLIENT_ID?.trim() || clientIds[0] || '';
  return {
    clientIds,
    oidcClientId,
    oidcClientSecret: process.env.GOOGLE_OIDC_CLIENT_SECRET?.trim() ?? '',
    oidcRedirectUri: process.env.GOOGLE_OIDC_REDIRECT_URI?.trim() ?? '',
    frontendUrl: (
      process.env.OAUTH_FRONTEND_URL?.trim() || 'http://localhost:3000'
    ).replace(/\/+$/, ''),
  };
});

export type GoogleConfig = ConfigType<typeof googleConfig>;
