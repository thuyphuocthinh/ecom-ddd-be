import {
  Inject,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CredentialProvider } from '@prisma/client';
import { createRemoteJWKSet, type JWTVerifyGetKey } from 'jose';
import {
  AuthErrorCodes,
  HashUtil,
  sendThirdPartyRequest,
  ThirdPartyHttpError,
} from '@/core/index.js';
import { googleConfig, type GoogleConfig } from '../../google.config.js';
import {
  AuthDomainException,
  type ExternalIdentity,
  type IGoogleTokenVerifier,
  type IOAuthProvider,
  type OAuthAuthorizeInput,
  type OAuthExchangeInput,
} from '../../domain/index.js';
import { JoseGoogleTokenVerifier } from '../google/jose-google-token-verifier.js';

export const GOOGLE_DISCOVERY_URL =
  'https://accounts.google.com/.well-known/openid-configuration';
export const GOOGLE_OIDC_CUSTOM_VERIFIER = 'GoogleOidcCustomVerifier';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5_000;

interface OidcDiscoveryDocument {
  authorization_endpoint?: string;
  token_endpoint?: string;
  jwks_uri?: string;
}

interface GoogleTokenEndpointResponse {
  id_token?: string;
  error?: string;
}

@Injectable()
export class GoogleOidcProvider implements IOAuthProvider {
  readonly key = 'google' as const;
  readonly credentialProvider = CredentialProvider.GOOGLE;
  private readonly logger = new Logger(GoogleOidcProvider.name);
  private cachedDiscovery: {
    doc: Required<OidcDiscoveryDocument>;
    expiresAt: number;
  } | null = null;
  private cachedVerifier: {
    jwksUri: string;
    verifier: IGoogleTokenVerifier;
  } | null = null;

  constructor(
    @Inject(googleConfig.KEY) private readonly config: GoogleConfig,
    @Optional()
    @Inject(GOOGLE_OIDC_CUSTOM_VERIFIER)
    private readonly customVerifier?: IGoogleTokenVerifier | null,
  ) {}

  get frontendUrl(): string {
    return this.config.frontendUrl;
  }

  isConfigured(): boolean {
    return Boolean(
      this.config.oidcClientId &&
      this.config.oidcClientSecret &&
      this.config.oidcRedirectUri,
    );
  }

  async buildAuthorizeUrl(input: OAuthAuthorizeInput): Promise<string> {
    this.assertConfigured();
    const discovery = await this.getDiscovery();
    const url = new URL(discovery.authorization_endpoint);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', this.config.oidcClientId);
    url.searchParams.set('redirect_uri', this.config.oidcRedirectUri);
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', input.state);
    url.searchParams.set('nonce', input.nonce);
    url.searchParams.set('code_challenge', input.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    return url.toString();
  }

  async exchangeCode(input: OAuthExchangeInput): Promise<ExternalIdentity> {
    this.assertConfigured();
    const discovery = await this.getDiscovery();
    const idToken = await this.requestIdToken(discovery.token_endpoint, input);
    const identity = await this.resolveVerifier(discovery.jwks_uri).verify(
      idToken,
    );

    if (
      !identity.nonce ||
      !HashUtil.timingSafeEqual(input.expectedNonce, identity.nonce)
    ) {
      throw new AuthDomainException(AuthErrorCodes.INVALID_GOOGLE_TOKEN);
    }
    if (!identity.emailVerified) {
      throw new AuthDomainException(AuthErrorCodes.GOOGLE_EMAIL_NOT_VERIFIED);
    }

    return {
      provider: CredentialProvider.GOOGLE,
      providerUserId: identity.sub,
      email: identity.email,
      emailVerified: identity.emailVerified,
      displayName: identity.name,
      avatarUrl: identity.picture,
      conflictError: AuthErrorCodes.GOOGLE_ACCOUNT_CONFLICT,
      replayTokenId: identity.tokenId,
      replayExpiresAt: identity.expiresAt,
    };
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new AuthDomainException(AuthErrorCodes.GOOGLE_NOT_CONFIGURED);
    }
  }

  private async requestIdToken(
    tokenEndpoint: string,
    input: OAuthExchangeInput,
  ): Promise<string> {
    const res = await this.callGoogle<GoogleTokenEndpointResponse>(
      tokenEndpoint,
      {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: input.code,
          redirect_uri: this.config.oidcRedirectUri,
          client_id: this.config.oidcClientId,
          client_secret: this.config.oidcClientSecret,
          code_verifier: input.codeVerifier,
        }),
      },
      'token',
    );

    if (res.error || !res.id_token) {
      throw new AuthDomainException(AuthErrorCodes.INVALID_GOOGLE_TOKEN);
    }
    return res.id_token;
  }

  private async getDiscovery(): Promise<Required<OidcDiscoveryDocument>> {
    const now = Date.now();
    if (this.cachedDiscovery && this.cachedDiscovery.expiresAt > now) {
      return this.cachedDiscovery.doc;
    }

    const doc = await this.callGoogle<OidcDiscoveryDocument>(
      GOOGLE_DISCOVERY_URL,
      { method: 'GET' },
      'discovery',
    );
    if (!doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) {
      throw new ServiceUnavailableException(
        'Google sign-in is temporarily unavailable',
      );
    }

    const validated: Required<OidcDiscoveryDocument> = {
      authorization_endpoint: doc.authorization_endpoint,
      token_endpoint: doc.token_endpoint,
      jwks_uri: doc.jwks_uri,
    };
    this.cachedDiscovery = { doc: validated, expiresAt: now + CACHE_TTL_MS };
    return validated;
  }

  private async callGoogle<T>(
    url: string,
    options: { method: 'GET' | 'POST'; body?: URLSearchParams },
    operation: 'discovery' | 'token',
  ): Promise<T> {
    try {
      return await sendThirdPartyRequest<T>('GoogleOidc', url, {
        ...options,
        timeoutMs: FETCH_TIMEOUT_MS,
      });
    } catch (error) {
      if (
        error instanceof ThirdPartyHttpError &&
        error.kind === 'INVALID_JSON' &&
        error.statusCode !== undefined &&
        error.statusCode < 500 &&
        operation === 'token'
      ) {
        throw new AuthDomainException(AuthErrorCodes.INVALID_GOOGLE_TOKEN);
      }
      this.logger.error(
        `Google OIDC ${operation} request failed: ${(error as Error).name}`,
      );
      throw new ServiceUnavailableException(
        'Google sign-in is temporarily unavailable',
      );
    }
  }

  private resolveVerifier(jwksUri: string): IGoogleTokenVerifier {
    if (this.customVerifier) return this.customVerifier;
    if (this.cachedVerifier && this.cachedVerifier.jwksUri === jwksUri) {
      return this.cachedVerifier.verifier;
    }
    const keys: JWTVerifyGetKey = createRemoteJWKSet(new URL(jwksUri), {
      timeoutDuration: FETCH_TIMEOUT_MS,
      cacheMaxAge: CACHE_TTL_MS,
    });
    const verifier = new JoseGoogleTokenVerifier(
      [this.config.oidcClientId],
      keys,
    );
    this.cachedVerifier = { jwksUri, verifier };
    return verifier;
  }
}
