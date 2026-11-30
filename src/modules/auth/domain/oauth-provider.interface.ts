import type { CredentialProvider } from '@prisma/client';
import type { ErrorCode } from '@/core/domain/exceptions/error-codes.js';

export const OAUTH_PROVIDERS = ['google', 'facebook'] as const;

export type OAuthProviderKey = (typeof OAUTH_PROVIDERS)[number];

/** Normalized identity returned by any OAuth 2.0 / OIDC provider adapter. */
export interface ExternalIdentity {
  provider: CredentialProvider;
  providerUserId: string;
  /** Lower-cased and trimmed when present. */
  email?: string;
  emailVerified: boolean;
  /** Optional fallback email for providers whose accounts may lack an email address. */
  fallbackEmail?: string;
  displayName?: string;
  avatarUrl?: string;
  /** Provider-specific conflict error (defaults to AUTH-016). */
  conflictError?: ErrorCode;
  /** Optional replay protection key (e.g. Google OIDC signed token id). */
  replayTokenId?: string;
  replayExpiresAt?: Date;
}

export interface OAuthAuthorizeInput {
  state: string;
  nonce: string;
  codeChallenge: string;
}

export interface OAuthExchangeInput {
  code: string;
  codeVerifier: string;
  expectedNonce: string;
}

/** Provider-specific adapter for the Unified Authorization Code + PKCE flow. */
export interface IOAuthProvider {
  readonly key: OAuthProviderKey;
  readonly credentialProvider: CredentialProvider;
  readonly frontendUrl: string;
  isConfigured(): boolean;
  buildAuthorizeUrl(input: OAuthAuthorizeInput): Promise<string>;
  exchangeCode(input: OAuthExchangeInput): Promise<ExternalIdentity>;
}

export interface IOAuthProviderRegistry {
  get(key: OAuthProviderKey): IOAuthProvider;
}

export const OAUTH_PROVIDER_REGISTRY = 'IOAuthProviderRegistry';
