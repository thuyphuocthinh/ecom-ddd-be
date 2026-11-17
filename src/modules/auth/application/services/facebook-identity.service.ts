import { Inject, Injectable, Logger } from '@nestjs/common';
import { AuthErrorCodes } from '@/core/domain/exceptions/error-codes.js';
import { AuthDomainException } from '../../domain/exceptions/auth.exception.js';
import { facebookConfig, type FacebookConfig } from '../../facebook.config.js';
import type { FacebookIdentity } from '../../domain/facebook-identity.js';

interface MetaDebugTokenResponse {
  data?: {
    app_id?: string | number;
    type?: string;
    application?: string;
    data_access_expires_at?: number;
    expires_at?: number;
    is_valid?: boolean;
    user_id?: string;
    error?: {
      code: number;
      message: string;
    };
  };
}

interface MetaUserProfileResponse {
  id: string;
  name?: string;
  email?: string;
  picture?: {
    data?: {
      height?: number;
      is_silhouette?: boolean;
      url?: string;
      width?: number;
    };
  };
}

@Injectable()
export class FacebookIdentityService {
  private readonly logger = new Logger(FacebookIdentityService.name);

  constructor(
    @Inject(facebookConfig.KEY)
    private readonly config: FacebookConfig,
  ) {}

  /**
   * Verifies the Facebook User Access Token:
   *  1. Sign in with Facebook must be configured (appId and appSecret present).
   *  2. Verifies token validity and app_id via Meta Graph API /debug_token.
   *  3. Fetches user profile (id, name, email, picture) via Meta Graph API /me.
   */
  async authenticate(userAccessToken: string): Promise<FacebookIdentity> {
    if (!this.config.appId || !this.config.appSecret) {
      throw new AuthDomainException(AuthErrorCodes.FACEBOOK_NOT_CONFIGURED);
    }

    if (!userAccessToken || typeof userAccessToken !== 'string') {
      throw new AuthDomainException(AuthErrorCodes.INVALID_FACEBOOK_TOKEN);
    }

    const appToken = `${this.config.appId}|${this.config.appSecret}`;
    const version = this.config.graphVersion || 'v21.0';

    // 1. Debug token with Meta
    const debugUrl = `https://graph.facebook.com/${version}/debug_token?input_token=${encodeURIComponent(
      userAccessToken,
    )}&access_token=${encodeURIComponent(appToken)}`;

    let debugData: MetaDebugTokenResponse;
    try {
      const debugRes = await fetch(debugUrl, { method: 'GET' });
      if (!debugRes.ok) {
        throw new AuthDomainException(AuthErrorCodes.INVALID_FACEBOOK_TOKEN);
      }
      debugData = (await debugRes.json()) as MetaDebugTokenResponse;
    } catch (err) {
      if (err instanceof AuthDomainException) throw err;
      this.logger.error(
        'Failed to connect to Meta Graph API for debug_token',
        err,
      );
      throw new AuthDomainException(AuthErrorCodes.FACEBOOK_NOT_CONFIGURED);
    }

    const tokenInfo = debugData?.data;
    if (
      !tokenInfo?.is_valid ||
      String(tokenInfo?.app_id) !== String(this.config.appId)
    ) {
      throw new AuthDomainException(AuthErrorCodes.INVALID_FACEBOOK_TOKEN);
    }

    // 2. Fetch user profile from Meta
    const meUrl = `https://graph.facebook.com/${version}/me?fields=id,name,email,picture.width(400)&access_token=${encodeURIComponent(
      userAccessToken,
    )}`;

    let profile: MetaUserProfileResponse;
    try {
      const meRes = await fetch(meUrl, { method: 'GET' });
      if (!meRes.ok) {
        throw new AuthDomainException(AuthErrorCodes.INVALID_FACEBOOK_TOKEN);
      }
      profile = (await meRes.json()) as MetaUserProfileResponse;
    } catch (err) {
      if (err instanceof AuthDomainException) throw err;
      this.logger.error(
        'Failed to fetch user profile from Meta Graph API',
        err,
      );
      throw new AuthDomainException(AuthErrorCodes.INVALID_FACEBOOK_TOKEN);
    }

    if (!profile?.id) {
      throw new AuthDomainException(AuthErrorCodes.INVALID_FACEBOOK_TOKEN);
    }

    return {
      id: String(profile.id),
      name: profile.name?.trim() || undefined,
      email: profile.email ? profile.email.toLowerCase().trim() : undefined,
      picture: profile.picture?.data?.url || undefined,
    };
  }
}
