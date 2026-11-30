import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FacebookIdentityService } from './facebook-identity.service.js';
import { AuthErrorCodes } from '@/core/domain/exceptions/error-codes.js';
import { AuthDomainException } from '../../domain/exceptions/auth.exception.js';
import type { FacebookConfig } from '../../facebook.config.js';

describe('FacebookIdentityService', () => {
  let service: FacebookIdentityService;
  let mockConfig: FacebookConfig;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    mockConfig = {
      appId: '1234567890',
      appSecret: 'mock_app_secret',
      graphVersion: 'v21.0',
      oauthRedirectUri: '',
      frontendUrl: 'http://localhost:3000',
    };
    service = new FacebookIdentityService(mockConfig);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('throws FACEBOOK_NOT_CONFIGURED when appId or appSecret is missing', async () => {
    const unconfigured = new FacebookIdentityService({
      appId: '',
      appSecret: '',
      graphVersion: 'v21.0',
      oauthRedirectUri: '',
      frontendUrl: 'http://localhost:3000',
    });

    await expect(unconfigured.authenticate('some_token')).rejects.toThrow(
      new AuthDomainException(AuthErrorCodes.FACEBOOK_NOT_CONFIGURED),
    );
  });

  it('throws INVALID_FACEBOOK_TOKEN when userAccessToken is empty', async () => {
    await expect(service.authenticate('')).rejects.toThrow(
      new AuthDomainException(AuthErrorCodes.INVALID_FACEBOOK_TOKEN),
    );
  });

  it('throws INVALID_FACEBOOK_TOKEN when debug_token endpoint returns error or not ok', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: { message: 'Invalid OAuth access token' } }),
    } as Response);

    await expect(service.authenticate('bad_token')).rejects.toThrow(
      new AuthDomainException(AuthErrorCodes.INVALID_FACEBOOK_TOKEN),
    );
  });

  it('throws INVALID_FACEBOOK_TOKEN when debug_token says is_valid is false', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          is_valid: false,
          app_id: '1234567890',
        },
      }),
    } as Response);

    await expect(service.authenticate('expired_token')).rejects.toThrow(
      new AuthDomainException(AuthErrorCodes.INVALID_FACEBOOK_TOKEN),
    );
  });

  it('throws INVALID_FACEBOOK_TOKEN when token belongs to another app (app_id mismatch)', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          is_valid: true,
          app_id: '9999999999', // Different App ID!
        },
      }),
    } as Response);

    await expect(service.authenticate('foreign_token')).rejects.toThrow(
      new AuthDomainException(AuthErrorCodes.INVALID_FACEBOOK_TOKEN),
    );
  });

  it('throws INVALID_FACEBOOK_TOKEN when /me endpoint returns error', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            is_valid: true,
            app_id: '1234567890',
          },
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({ error: { message: 'User not found' } }),
      } as Response);

    await expect(service.authenticate('valid_token')).rejects.toThrow(
      new AuthDomainException(AuthErrorCodes.INVALID_FACEBOOK_TOKEN),
    );
  });

  it('returns FacebookIdentity when token is genuine and profile is fetched successfully', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            is_valid: true,
            app_id: '1234567890',
            user_id: 'fb-user-123',
          },
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 'fb-user-123',
          name: 'Nguyễn Văn Facebook',
          email: 'User.FB@Gmail.Com ',
          picture: {
            data: {
              url: 'https://platform-lookaside.fbsbx.com/platform/profilepic/?psid=123',
            },
          },
        }),
      } as Response);

    const identity = await service.authenticate('valid_fb_token');

    expect(identity).toEqual({
      id: 'fb-user-123',
      name: 'Nguyễn Văn Facebook',
      email: 'user.fb@gmail.com', // Normalized to lowercase and trimmed
      picture:
        'https://platform-lookaside.fbsbx.com/platform/profilepic/?psid=123',
    });
  });

  it('handles Facebook user with no email (phone registration) without throwing', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            is_valid: true,
            app_id: '1234567890',
            user_id: 'fb-phone-only',
          },
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 'fb-phone-only',
          name: 'Khách Không Có Email',
          // email field is absent
        }),
      } as Response);

    const identity = await service.authenticate('valid_fb_token');

    expect(identity.id).toBe('fb-phone-only');
    expect(identity.name).toBe('Khách Không Có Email');
    expect(identity.email).toBeUndefined();
  });
});
