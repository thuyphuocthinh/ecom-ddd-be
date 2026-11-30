import { BadRequestException, Injectable } from '@nestjs/common';
import type {
  IOAuthProvider,
  IOAuthProviderRegistry,
  OAuthProviderKey,
} from '../../domain/index.js';
import { FacebookOAuthProvider } from './facebook-oauth.provider.js';
import { GoogleOidcProvider } from './google-oidc.provider.js';

@Injectable()
export class OAuthProviderRegistry implements IOAuthProviderRegistry {
  private readonly providers: Map<OAuthProviderKey, IOAuthProvider>;

  constructor(
    googleProvider: GoogleOidcProvider,
    facebookProvider: FacebookOAuthProvider,
  ) {
    this.providers = new Map<OAuthProviderKey, IOAuthProvider>([
      [googleProvider.key, googleProvider],
      [facebookProvider.key, facebookProvider],
    ]);
  }

  get(key: OAuthProviderKey): IOAuthProvider {
    const provider = this.providers.get(key);
    if (!provider) {
      throw new BadRequestException(`Unsupported OAuth provider: ${key}`);
    }
    return provider;
  }
}
