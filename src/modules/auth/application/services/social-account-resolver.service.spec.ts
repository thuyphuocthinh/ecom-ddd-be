import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { CredentialProvider } from '@prisma/client';
import {
  AuthErrorCodes,
  UserErrorCodes,
} from '@/core/domain/exceptions/error-codes.js';
import {
  UserDomainException,
  type IUserRepository,
} from '../../../users/domain/index.js';
import type {
  ExternalIdentity,
  ICredentialRepository,
} from '../../domain/index.js';
import type { AccountMailer } from './account-mailer.service.js';
import { SocialAccountResolver } from './social-account-resolver.service.js';

const IDENTITY: ExternalIdentity = {
  provider: CredentialProvider.GOOGLE,
  providerUserId: 'ext-123',
  email: 'jane@example.com',
  emailVerified: true,
  displayName: 'Jane Doe',
  avatarUrl: 'https://example.com/avatar.png',
  conflictError: AuthErrorCodes.GOOGLE_ACCOUNT_CONFLICT,
};

const existingUser = (
  credentials: Array<{ provider: CredentialProvider; identifier: string }> = [],
  isActive = true,
) => ({
  id: 'user-1',
  role: 'CUSTOMER',
  status: isActive ? 'ACTIVE' : 'SUSPENDED',
  isActive,
  credentials,
});

describe('SocialAccountResolver', () => {
  let userRepo: {
    findByCredential: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };
  let credentialRepo: {
    linkSocial: ReturnType<typeof vi.fn>;
    fillProfileIfEmpty: ReturnType<typeof vi.fn>;
  };
  let mailer: { sendSocialLinked: ReturnType<typeof vi.fn> };
  let resolver: SocialAccountResolver;

  beforeEach(() => {
    vi.restoreAllMocks();
    userRepo = {
      findByCredential: vi.fn().mockResolvedValue(null),
      save: vi.fn().mockResolvedValue(undefined),
    };
    credentialRepo = {
      linkSocial: vi.fn().mockResolvedValue('LINKED'),
      fillProfileIfEmpty: vi.fn().mockResolvedValue(undefined),
    };
    mailer = { sendSocialLinked: vi.fn().mockResolvedValue(undefined) };
    resolver = new SocialAccountResolver(
      userRepo as unknown as IUserRepository,
      credentialRepo as unknown as ICredentialRepository,
      mailer as unknown as AccountMailer,
    );
  });

  it('logs in immediately when (provider, providerUserId) is already linked', async () => {
    const user = existingUser([
      { provider: CredentialProvider.GOOGLE, identifier: 'ext-123' },
    ]);
    userRepo.findByCredential.mockResolvedValueOnce(user);

    const res = await resolver.resolve(IDENTITY);

    expect(res).toEqual({ user, isNewUser: false });
    expect(credentialRepo.linkSocial).not.toHaveBeenCalled();
    expect(userRepo.save).not.toHaveBeenCalled();
  });

  it('refuses suspended accounts with AUTH-020', async () => {
    userRepo.findByCredential.mockResolvedValueOnce(existingUser([], false));

    await expect(resolver.resolve(IDENTITY)).rejects.toMatchObject({
      code: AuthErrorCodes.ACCOUNT_SUSPENDED.code,
    });
  });

  it('auto-links to existing verified email account, sends notice, and fills empty profile', async () => {
    const emailUser = existingUser([
      { provider: CredentialProvider.EMAIL, identifier: 'jane@example.com' },
    ]);
    userRepo.findByCredential
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(emailUser);

    const res = await resolver.resolve(IDENTITY);

    expect(res).toEqual({ user: emailUser, isNewUser: false });
    expect(credentialRepo.linkSocial).toHaveBeenCalledWith(
      'user-1',
      CredentialProvider.GOOGLE,
      'ext-123',
    );
    expect(mailer.sendSocialLinked).toHaveBeenCalledWith(
      CredentialProvider.GOOGLE,
      'jane@example.com',
    );
    expect(credentialRepo.fillProfileIfEmpty).toHaveBeenCalledWith('user-1', {
      displayName: 'Jane Doe',
      avatarUrl: 'https://example.com/avatar.png',
    });
  });

  it('swallows profile-fill errors without failing the linked login', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const emailUser = existingUser([
      { provider: CredentialProvider.EMAIL, identifier: 'jane@example.com' },
    ]);
    userRepo.findByCredential
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(emailUser);
    credentialRepo.fillProfileIfEmpty.mockRejectedValueOnce(
      new Error('DB glitch'),
    );

    const res = await resolver.resolve(IDENTITY);
    expect(res.isNewUser).toBe(false);
  });

  it('does not auto-link by email when emailVerified is false', async () => {
    await resolver.resolve({ ...IDENTITY, emailVerified: false });

    expect(userRepo.findByCredential).toHaveBeenCalledTimes(1);
    expect(credentialRepo.linkSocial).not.toHaveBeenCalled();
    expect(userRepo.save).toHaveBeenCalledTimes(1);
  });

  it('throws conflict error when existing email account already has a different credential for that provider', async () => {
    const emailUser = existingUser([
      { provider: CredentialProvider.EMAIL, identifier: 'jane@example.com' },
      { provider: CredentialProvider.GOOGLE, identifier: 'other-sub' },
    ]);
    userRepo.findByCredential
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(emailUser);

    await expect(resolver.resolve(IDENTITY)).rejects.toMatchObject({
      code: AuthErrorCodes.GOOGLE_ACCOUNT_CONFLICT.code,
    });
    expect(credentialRepo.linkSocial).not.toHaveBeenCalled();
  });

  it('creates a new account with fallbackEmail when email is absent', async () => {
    const res = await resolver.resolve({
      provider: CredentialProvider.FACEBOOK,
      providerUserId: 'fb-99',
      email: undefined,
      emailVerified: false,
      fallbackEmail: 'fb_fb-99@facebook.ecom.vn',
      displayName: 'FB User',
      avatarUrl: 'http://insecure.example.com/pic.jpg',
      conflictError: AuthErrorCodes.FACEBOOK_ACCOUNT_CONFLICT,
    });

    expect(res.isNewUser).toBe(true);
    const saved = userRepo.save.mock.calls[0][0];
    expect(saved.displayName).toBe('FB User');
    expect(saved.avatarUrl).toBeNull();
    expect(saved.credentials).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          provider: CredentialProvider.FACEBOOK,
          identifier: 'fb-99',
        }),
        expect.objectContaining({
          provider: CredentialProvider.EMAIL,
          identifier: 'fb_fb-99@facebook.ecom.vn',
        }),
      ]),
    );
  });

  it('retries resolve once when concurrent user creation hits EMAIL_ALREADY_EXISTS', async () => {
    const existing = existingUser([
      { provider: CredentialProvider.GOOGLE, identifier: 'ext-123' },
    ]);
    userRepo.save.mockRejectedValueOnce(
      new UserDomainException(UserErrorCodes.EMAIL_ALREADY_EXISTS),
    );
    userRepo.findByCredential
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existing);

    const res = await resolver.resolve(IDENTITY);
    expect(res).toEqual({ user: existing, isNewUser: false });
  });
});
