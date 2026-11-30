import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CredentialProvider } from '@prisma/client';
import {
  AuthErrorCodes,
  sendThirdPartyRequest,
  ThirdPartyHttpError,
} from '@/core/index.js';
import { facebookConfig, type FacebookConfig } from '../../facebook.config.js';
import {
  AuthDomainException,
  type ExternalIdentity,
  type IOAuthProvider,
  type OAuthAuthorizeInput,
  type OAuthExchangeInput,
} from '../../domain/index.js';

const FETCH_TIMEOUT_MS = 5_000;

interface FacebookTokenResponse {
  access_token?: string;
  error?: unknown;
}

interface FacebookMeResponse {
  id?: string;
  name?: string;
  email?: string;
  picture?: { data?: { url?: string } };
  error?: unknown;
}

@Injectable()
export class FacebookOAuthProvider implements IOAuthProvider {
  readonly key = 'facebook' as const;
  readonly credentialProvider = CredentialProvider.FACEBOOK;
  private readonly logger = new Logger(FacebookOAuthProvider.name);

  constructor(
    @Inject(facebookConfig.KEY) private readonly config: FacebookConfig,
  ) {}

  get frontendUrl(): string {
    return this.config.frontendUrl;
  }

  isConfigured(): boolean {
    return Boolean(
      this.config.appId &&
      this.config.appSecret &&
      this.config.oauthRedirectUri,
    );
  }

  async buildAuthorizeUrl(input: OAuthAuthorizeInput): Promise<string> {
    this.assertConfigured();
    const version = this.config.graphVersion || 'v21.0';
    const url = new URL(`https://www.facebook.com/${version}/dialog/oauth`);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', this.config.appId);
    url.searchParams.set('redirect_uri', this.config.oauthRedirectUri);
    url.searchParams.set('scope', 'public_profile,email');
    url.searchParams.set('state', input.state);
    url.searchParams.set('code_challenge', input.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    return url.toString();
  }

  async exchangeCode(input: OAuthExchangeInput): Promise<ExternalIdentity> {
    this.assertConfigured();
    const version = this.config.graphVersion || 'v21.0';

    const tokenRes = await this.callMeta<FacebookTokenResponse>(
      `https://graph.facebook.com/${version}/oauth/access_token`,
      {
        method: 'POST',
        body: new URLSearchParams({
          client_id: this.config.appId,
          client_secret: this.config.appSecret,
          redirect_uri: this.config.oauthRedirectUri,
          code: input.code,
          code_verifier: input.codeVerifier,
        }),
      },
    );
    if (tokenRes.error || !tokenRes.access_token) {
      throw new AuthDomainException(AuthErrorCodes.INVALID_FACEBOOK_TOKEN);
    }

    const profile = await this.callMeta<FacebookMeResponse>(
      `https://graph.facebook.com/${version}/me?fields=id,name,email,picture.width(400)`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${tokenRes.access_token}` },
      },
    );
    if (profile.error || !profile.id) {
      throw new AuthDomainException(AuthErrorCodes.INVALID_FACEBOOK_TOKEN);
    }

    const providerUserId = String(profile.id);
    const email = profile.email?.trim().toLowerCase() || undefined;
    return {
      provider: CredentialProvider.FACEBOOK,
      providerUserId,
      email,
      emailVerified: Boolean(email),
      fallbackEmail: `fb_${providerUserId}@facebook.ecom.vn`,
      displayName: profile.name?.trim() || undefined,
      avatarUrl: profile.picture?.data?.url || undefined,
      conflictError: AuthErrorCodes.FACEBOOK_ACCOUNT_CONFLICT,
    };
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new AuthDomainException(AuthErrorCodes.FACEBOOK_NOT_CONFIGURED);
    }
  }

  private async callMeta<T>(
    url: string,
    options: {
      method: 'GET' | 'POST';
      headers?: Record<string, string>;
      body?: URLSearchParams;
    },
  ): Promise<T> {
    try {
      return await sendThirdPartyRequest<T>('FacebookOAuth', url, {
        ...options,
        timeoutMs: FETCH_TIMEOUT_MS,
      });
    } catch (error) {
      if (
        error instanceof ThirdPartyHttpError &&
        error.kind === 'INVALID_JSON' &&
        error.statusCode !== undefined &&
        error.statusCode < 500
      ) {
        throw new AuthDomainException(AuthErrorCodes.INVALID_FACEBOOK_TOKEN);
      }
      this.logger.error(
        `Facebook OAuth request failed: ${(error as Error).name}`,
      );
      throw new ServiceUnavailableException(
        'Facebook sign-in is temporarily unavailable',
      );
    }
  }
}
