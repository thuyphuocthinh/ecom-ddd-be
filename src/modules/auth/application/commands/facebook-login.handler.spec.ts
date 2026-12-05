import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { CredentialProvider, UserRole, UserStatus } from '@prisma/client';
import { FacebookLoginHandler } from './facebook-login.handler.js';
import { FacebookLoginCommand } from './facebook-login.command.js';
import {
  AuthErrorCodes,
  UserErrorCodes,
} from '@/core/domain/exceptions/error-codes.js';
import {
  User,
  UserDomainException,
  type IUserRepository,
} from '../../../users/domain/index.js';
import {
  AuthDomainException,
  type FacebookIdentity,
  type ICredentialRepository,
} from '../../domain/index.js';
import type { AccountMailer } from '../services/account-mailer.service.js';
import type { FacebookIdentityService } from '../services/facebook-identity.service.js';
import type { CustomerSessionService } from '../services/customer-session.service.js';
import { SocialAccountResolver } from '../services/social-account-resolver.service.js';

const CLIENT = {
  ip: '203.0.113.7',
  userAgent: 'Mozilla/5.0',
  deviceId: '550e8400-e29b-41d4-a716-446655440000',
};
const TOKENS = {
  accessToken: 'access-token-xyz',
  refreshToken: 'refresh-token-xyz',
};
const FB_IDENTITY: FacebookIdentity = {
  id: 'fb-user-12345',
  email: 'facebook.user@example.com',
  name: 'Facebook User',
  picture: 'https://graph.facebook.com/12345/picture',
};

const loginCommand = (token = 'fb-access-token') =>
  new FacebookLoginCommand(token, CLIENT);

const mockUser = (
  id = 'user-1',
  credentials: Array<{ provider: CredentialProvider; identifier: string }> = [],
  status = UserStatus.ACTIVE,
) => {
  const user = new User(
    id,
    UserRole.CUSTOMER,
    'Existing Name',
    'https://example.com/photo.jpg',
    new Date(),
    new Date(),
    credentials.map(
      (c, idx) =>
        ({
          id: `cred-${idx}`,
          provider: c.provider,
          identifier: c.identifier,
          secret: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        }) as any,
    ),
    status,
  );
  return user;
};

describe('FacebookLoginHandler', () => {
  let handler: FacebookLoginHandler;
  let userRepo: {
    findByCredential: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };
  let credentialRepo: {
    linkSocial: ReturnType<typeof vi.fn>;
    fillProfileIfEmpty: ReturnType<typeof vi.fn>;
  };
  let identities: {
    authenticate: ReturnType<typeof vi.fn>;
  };
  let customerSessions: { issue: ReturnType<typeof vi.fn> };
  let mailer: { sendSocialLinked: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    userRepo = {
      findByCredential: vi.fn().mockResolvedValue(null),
      save: vi.fn().mockResolvedValue(undefined),
    };
    credentialRepo = {
      linkSocial: vi.fn().mockResolvedValue('LINKED'),
      fillProfileIfEmpty: vi.fn().mockResolvedValue(undefined),
    };
    identities = {
      authenticate: vi.fn().mockResolvedValue(FB_IDENTITY),
    };
    customerSessions = { issue: vi.fn().mockResolvedValue(TOKENS) };
    mailer = { sendSocialLinked: vi.fn().mockResolvedValue(undefined) };

    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

    const resolver = new SocialAccountResolver(
      userRepo as unknown as IUserRepository,
      credentialRepo as unknown as ICredentialRepository,
      mailer as unknown as AccountMailer,
    );
    handler = new FacebookLoginHandler(
      identities as unknown as FacebookIdentityService,
      resolver,
      customerSessions as unknown as CustomerSessionService,
    );
  });

  it('logs in an existing user already linked to Facebook (AC-16)', async () => {
    const existing = mockUser('user-fb-1', [
      { provider: CredentialProvider.FACEBOOK, identifier: FB_IDENTITY.id },
    ]);
    userRepo.findByCredential.mockResolvedValue(existing);

    const result = await handler.execute(loginCommand());

    expect(result).toEqual({ ...TOKENS, isNewUser: false });
    expect(userRepo.findByCredential).toHaveBeenCalledWith(
      CredentialProvider.FACEBOOK,
      FB_IDENTITY.id,
    );
    expect(customerSessions.issue).toHaveBeenCalledWith({
      user: existing,
      client: CLIENT,
      isNewRegistration: false,
    });
    expect(userRepo.save).not.toHaveBeenCalled();
  });

  it('creates a new user when no account matches Facebook ID or email (AC-17)', async () => {
    userRepo.findByCredential.mockResolvedValue(null);

    const result = await handler.execute(loginCommand());

    expect(result).toEqual({ ...TOKENS, isNewUser: true });
    expect(userRepo.save).toHaveBeenCalledOnce();
    const savedUser = userRepo.save.mock.calls[0][0] as User;
    expect(savedUser.displayName).toBe(FB_IDENTITY.name);
    expect(savedUser.avatarUrl).toBe(FB_IDENTITY.picture);
    expect(savedUser.credentials).toHaveLength(2);
    expect(savedUser.credentials[0].provider).toBe(CredentialProvider.FACEBOOK);
    expect(savedUser.credentials[0].identifier).toBe(FB_IDENTITY.id);
    expect(savedUser.credentials[1].provider).toBe(CredentialProvider.EMAIL);
    expect(savedUser.credentials[1].identifier).toBe(FB_IDENTITY.email);
    expect(customerSessions.issue).toHaveBeenCalledWith({
      user: savedUser,
      client: CLIENT,
      isNewRegistration: true,
    });
  });

  it('generates a fallback email when Facebook profile does not provide an email (AC-19)', async () => {
    identities.authenticate.mockResolvedValue({
      id: 'fb-no-email-id',
      email: undefined,
      name: 'No Email User',
      picture: undefined,
    });
    userRepo.findByCredential.mockResolvedValue(null);

    const result = await handler.execute(loginCommand());

    expect(result).toEqual({ ...TOKENS, isNewUser: true });
    expect(userRepo.save).toHaveBeenCalledOnce();
    const savedUser = userRepo.save.mock.calls[0][0] as User;
    expect(savedUser.credentials).toHaveLength(2);
    expect(savedUser.credentials[0].provider).toBe(CredentialProvider.FACEBOOK);
    expect(savedUser.credentials[0].identifier).toBe('fb-no-email-id');
    expect(savedUser.credentials[1].provider).toBe(CredentialProvider.EMAIL);
    expect(savedUser.credentials[1].identifier).toBe(
      'fb_fb-no-email-id@facebook.ecom.vn',
    );
  });

  it('auto-links Facebook to an existing account with the same email (AC-18)', async () => {
    const existing = mockUser('user-email-1', [
      { provider: CredentialProvider.EMAIL, identifier: FB_IDENTITY.email! },
    ]);
    userRepo.findByCredential.mockImplementation(async (provider) => {
      if (provider === CredentialProvider.FACEBOOK) return null;
      if (provider === CredentialProvider.EMAIL) return existing;
      return null;
    });

    const result = await handler.execute(loginCommand());

    expect(result).toEqual({ ...TOKENS, isNewUser: false });
    expect(credentialRepo.linkSocial).toHaveBeenCalledWith(
      existing.id,
      CredentialProvider.FACEBOOK,
      FB_IDENTITY.id,
    );
    expect(mailer.sendSocialLinked).toHaveBeenCalledWith(
      CredentialProvider.FACEBOOK,
      FB_IDENTITY.email,
    );
    expect(credentialRepo.fillProfileIfEmpty).toHaveBeenCalledWith(
      existing.id,
      {
        displayName: FB_IDENTITY.name,
        avatarUrl: FB_IDENTITY.picture,
      },
    );
    expect(customerSessions.issue).toHaveBeenCalledWith({
      user: existing,
      client: CLIENT,
      isNewRegistration: false,
    });
  });

  it('refuses to link if existing email user already has a different Facebook linked (AC-21)', async () => {
    const existingWithOtherFb = mockUser('user-conflict', [
      { provider: CredentialProvider.EMAIL, identifier: FB_IDENTITY.email! },
      { provider: CredentialProvider.FACEBOOK, identifier: 'different-fb-id' },
    ]);
    userRepo.findByCredential.mockImplementation(async (provider) => {
      if (provider === CredentialProvider.FACEBOOK) return null;
      if (provider === CredentialProvider.EMAIL) return existingWithOtherFb;
      return null;
    });

    const promise = handler.execute(loginCommand());
    await expect(promise).rejects.toThrow(AuthDomainException);
    await expect(promise).rejects.toMatchObject({
      code: AuthErrorCodes.FACEBOOK_ACCOUNT_CONFLICT.code,
    });
    expect(credentialRepo.linkSocial).not.toHaveBeenCalled();
    expect(customerSessions.issue).not.toHaveBeenCalled();
  });

  it('refuses login when existing account is suspended (AUTH-020)', async () => {
    const suspended = mockUser(
      'suspended-user',
      [{ provider: CredentialProvider.FACEBOOK, identifier: FB_IDENTITY.id }],
      UserStatus.SUSPENDED,
    );
    userRepo.findByCredential.mockResolvedValue(suspended);

    await expect(handler.execute(loginCommand())).rejects.toThrow(
      AuthDomainException,
    );
    await expect(handler.execute(loginCommand())).rejects.toMatchObject({
      code: AuthErrorCodes.ACCOUNT_SUSPENDED.code,
    });
    expect(customerSessions.issue).not.toHaveBeenCalled();
  });

  it('retries resolving account if concurrent insert creates user at same moment', async () => {
    userRepo.findByCredential
      .mockResolvedValueOnce(null) // attempt 0: FB lookup null
      .mockResolvedValueOnce(null) // attempt 0: email lookup null
      .mockResolvedValueOnce(
        mockUser('created-concurrently', [
          { provider: CredentialProvider.FACEBOOK, identifier: FB_IDENTITY.id },
        ]),
      ); // attempt 1: FB lookup finds user

    userRepo.save.mockRejectedValueOnce(
      new UserDomainException(UserErrorCodes.EMAIL_ALREADY_EXISTS),
    );

    const result = await handler.execute(loginCommand());

    expect(result).toEqual({ ...TOKENS, isNewUser: false });
    expect(userRepo.findByCredential).toHaveBeenCalledTimes(3);
    expect(customerSessions.issue).toHaveBeenCalled();
  });

  it('propagates authentication error from FacebookIdentityService', async () => {
    identities.authenticate.mockRejectedValue(
      new AuthDomainException(AuthErrorCodes.INVALID_FACEBOOK_TOKEN),
    );

    await expect(handler.execute(loginCommand())).rejects.toThrow(
      AuthDomainException,
    );
    expect(userRepo.findByCredential).not.toHaveBeenCalled();
    expect(customerSessions.issue).not.toHaveBeenCalled();
  });
});
