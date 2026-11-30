import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import type { OAuthProviderKey } from '../../domain/index.js';
import type { FacebookOAuthProvider } from './facebook-oauth.provider.js';
import type { GoogleOidcProvider } from './google-oidc.provider.js';
import { OAuthProviderRegistry } from './oauth-provider.registry.js';

describe('OAuthProviderRegistry', () => {
  it('returns the registered provider by key and throws 400 for unsupported keys', () => {
    const google = { key: 'google' } as GoogleOidcProvider;
    const facebook = { key: 'facebook' } as FacebookOAuthProvider;
    const registry = new OAuthProviderRegistry(google, facebook);

    expect(registry.get('google')).toBe(google);
    expect(registry.get('facebook')).toBe(facebook);
    expect(() => registry.get('github' as OAuthProviderKey)).toThrow(
      BadRequestException,
    );
  });
});
