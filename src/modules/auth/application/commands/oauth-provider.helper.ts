import { AuthErrorCodes } from '@/core/domain/exceptions/error-codes.js';
import {
  AuthDomainException,
  type IOAuthProvider,
  type IOAuthProviderRegistry,
  type OAuthProviderKey,
} from '../../domain/index.js';

export function getConfiguredOAuthProvider(
  registry: IOAuthProviderRegistry,
  key: OAuthProviderKey,
): IOAuthProvider {
  const provider = registry.get(key);
  if (!provider.isConfigured()) {
    throw new AuthDomainException(
      key === 'facebook'
        ? AuthErrorCodes.FACEBOOK_NOT_CONFIGURED
        : AuthErrorCodes.GOOGLE_NOT_CONFIGURED,
    );
  }
  return provider;
}
