import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  CredentialProvider,
  type UserRole,
  type UserStatus,
} from '@prisma/client';
import { FacebookLoginCommand } from './facebook-login.command.js';
import {
  AuthErrorCodes,
  UserErrorCodes,
} from '@/core/domain/exceptions/error-codes.js';
import {
  User,
  UserDomainException,
  type IUserRepository as IUserRepositoryType,
} from '../../../users/domain/index.js';
import {
  AuthDomainException,
  type FacebookIdentity,
  type ICredentialRepository,
  LinkFacebookResult,
} from '../../domain/index.js';
import { AccountMailer } from '../services/account-mailer.service.js';
import { FacebookIdentityService } from '../services/facebook-identity.service.js';
import { SessionIssuer } from '../services/session-issuer.service.js';

interface Account {
  user: { id: string; role: UserRole; status: UserStatus };
  isNewUser: boolean;
}

export interface FacebookLoginResult {
  accessToken: string;
  refreshToken: string;
  isNewUser: boolean;
}

/**
 * Logs a person in with a Facebook User Access Token.
 * Order of account resolution:
 *  1. Facebook ID is already linked to an account -> login immediately.
 *  2. An account has the same email (if email returned by FB) -> link Facebook to it and notify owner.
 *     If that account has a DIFFERENT Facebook account linked -> throw AUTH-016 conflict.
 *  3. Otherwise, create a new User account with Facebook credential and email credential
 *     (using fallback `fb_{id}@facebook.ecom.vn` if Facebook account has no email).
 */
@CommandHandler(FacebookLoginCommand)
export class FacebookLoginHandler implements ICommandHandler<FacebookLoginCommand> {
  private readonly logger = new Logger(FacebookLoginHandler.name);

  constructor(
    @Inject('IUserRepository')
    private readonly userRepo: IUserRepositoryType,
    @Inject('ICredentialRepository')
    private readonly credentialRepo: ICredentialRepository,
    private readonly identities: FacebookIdentityService,
    private readonly sessionIssuer: SessionIssuer,
    private readonly accountMailer: AccountMailer,
  ) {}

  async execute(command: FacebookLoginCommand): Promise<FacebookLoginResult> {
    const identity = await this.identities.authenticate(command.accessToken);

    const { user, isNewUser } = await this.resolveAccount(identity, 0);
    const tokens = await this.sessionIssuer.start(user, command.client);
    return { ...tokens, isNewUser };
  }

  private async resolveAccount(
    identity: FacebookIdentity,
    attempt: number,
  ): Promise<Account> {
    // 1. Already linked by Facebook ID
    const linked = await this.userRepo.findByCredential(
      CredentialProvider.FACEBOOK,
      identity.id,
    );
    if (linked) return { user: this.mustBeActive(linked), isNewUser: false };

    // 2. An account with this email (if FB provided an email)
    if (identity.email) {
      const sameEmail = await this.userRepo.findByCredential(
        CredentialProvider.EMAIL,
        identity.email,
      );
      if (sameEmail) {
        return this.linkToExisting(
          this.mustBeActive(sameEmail),
          identity,
          attempt,
        );
      }
    }

    // 3. A new account
    return this.createAccount(identity, attempt);
  }

  private mustBeActive(account: User): User {
    if (!account.isActive) {
      throw new AuthDomainException(AuthErrorCodes.ACCOUNT_SUSPENDED);
    }
    return account;
  }

  private async linkToExisting(
    account: User,
    identity: FacebookIdentity,
    attempt: number,
  ): Promise<Account> {
    const hasFacebook = account.credentials.some(
      (c) => c.provider === CredentialProvider.FACEBOOK,
    );
    if (hasFacebook) {
      throw this.conflict();
    }

    const result = await this.credentialRepo.linkFacebook(
      account.id,
      identity.id,
    );
    if (result === LinkFacebookResult.LINKED) {
      if (identity.email) {
        await this.accountMailer.sendFacebookLinked(identity.email);
      }
      try {
        await this.credentialRepo.fillProfileIfEmpty(account.id, {
          displayName: identity.name ?? null,
          avatarUrl: identity.picture ?? null,
        });
      } catch (error) {
        this.logger.error(
          `Could not fill in profile after linking Facebook: ${(error as Error).name}`,
        );
      }
      return { user: account, isNewUser: false };
    }

    if (attempt === 0) return this.resolveAccount(identity, 1);
    throw this.conflict();
  }

  private async createAccount(
    identity: FacebookIdentity,
    attempt: number,
  ): Promise<Account> {
    const displayName = identity.name ?? null;
    const avatarUrl = identity.picture ?? null;
    const user = User.create(randomUUID(), undefined, displayName, avatarUrl);

    user.addCredential(
      randomUUID(),
      CredentialProvider.FACEBOOK,
      identity.id,
      null,
    );

    // Fallback email if Facebook user has no email registered (AC-19)
    const email = identity.email ?? `fb_${identity.id}@facebook.ecom.vn`;
    user.addCredential(randomUUID(), CredentialProvider.EMAIL, email, null);

    try {
      await this.userRepo.save(user);
    } catch (error) {
      if (
        attempt === 0 &&
        error instanceof UserDomainException &&
        error.code === UserErrorCodes.EMAIL_ALREADY_EXISTS.code
      ) {
        return this.resolveAccount(identity, 1);
      }
      throw error;
    }
    return { user, isNewUser: true };
  }

  private conflict(): AuthDomainException {
    return new AuthDomainException(AuthErrorCodes.FACEBOOK_ACCOUNT_CONFLICT);
  }
}
