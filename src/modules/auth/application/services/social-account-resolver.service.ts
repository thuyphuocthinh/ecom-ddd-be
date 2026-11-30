import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  CredentialProvider,
  type UserRole,
  type UserStatus,
} from '@prisma/client';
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
  type ExternalIdentity,
  type ICredentialRepository,
} from '../../domain/index.js';
import { AccountMailer } from './account-mailer.service.js';
import { profileOf } from './google-profile.js';

export interface ResolvedSocialAccount {
  user: { id: string; role: UserRole; status: UserStatus };
  isNewUser: boolean;
}

/**
 * Resolves any verified `ExternalIdentity` into an active local User:
 *  1. Linked `(provider, providerUserId)` -> that account.
 *  2. Verified matching `email` -> auto-link + security notice email (refuses conflict).
 *  3. Otherwise -> create a new account with the social credential + passwordless EMAIL credential.
 */
@Injectable()
export class SocialAccountResolver {
  private readonly logger = new Logger(SocialAccountResolver.name);

  constructor(
    @Inject('IUserRepository')
    private readonly userRepo: IUserRepositoryType,
    @Inject('ICredentialRepository')
    private readonly credentialRepo: ICredentialRepository,
    private readonly accountMailer: AccountMailer,
  ) {}

  async resolve(
    identity: ExternalIdentity,
    attempt = 0,
  ): Promise<ResolvedSocialAccount> {
    const linked = await this.userRepo.findByCredential(
      identity.provider,
      identity.providerUserId,
    );
    if (linked) return { user: this.mustBeActive(linked), isNewUser: false };

    if (identity.email && identity.emailVerified) {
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
    identity: ExternalIdentity,
    attempt: number,
  ): Promise<ResolvedSocialAccount> {
    const hasProvider = account.credentials.some(
      (c) => c.provider === identity.provider,
    );
    if (hasProvider) {
      throw this.conflict(identity);
    }

    const result = await this.credentialRepo.linkSocial(
      account.id,
      identity.provider,
      identity.providerUserId,
    );
    if (result === 'LINKED') {
      if (identity.email) {
        await this.accountMailer.sendSocialLinked(
          identity.provider,
          identity.email,
        );
      }
      await this.tryFillProfile(account.id, identity);
      return { user: account, isNewUser: false };
    }

    if (attempt === 0) return this.resolve(identity, 1);
    throw this.conflict(identity);
  }

  private async tryFillProfile(
    userId: string,
    identity: ExternalIdentity,
  ): Promise<void> {
    try {
      await this.credentialRepo.fillProfileIfEmpty(
        userId,
        profileOf({ name: identity.displayName, picture: identity.avatarUrl }),
      );
    } catch (error) {
      this.logger.error(
        `Could not fill in the profile after linking ${identity.provider}: ${(error as Error).name}`,
      );
    }
  }

  private async createAccount(
    identity: ExternalIdentity,
    attempt: number,
  ): Promise<ResolvedSocialAccount> {
    const { displayName, avatarUrl } = profileOf({
      name: identity.displayName,
      picture: identity.avatarUrl,
    });
    const user = User.create(randomUUID(), undefined, displayName, avatarUrl);
    user.addCredential(
      randomUUID(),
      identity.provider,
      identity.providerUserId,
      null,
    );

    const email = identity.email ?? identity.fallbackEmail;
    if (email) {
      user.addCredential(randomUUID(), CredentialProvider.EMAIL, email, null);
    }

    try {
      await this.userRepo.save(user);
    } catch (error) {
      if (
        attempt === 0 &&
        error instanceof UserDomainException &&
        error.code === UserErrorCodes.EMAIL_ALREADY_EXISTS.code
      ) {
        return this.resolve(identity, 1);
      }
      throw error;
    }
    return { user, isNewUser: true };
  }

  private conflict(identity: ExternalIdentity): AuthDomainException {
    return new AuthDomainException(
      identity.conflictError ?? AuthErrorCodes.GOOGLE_ACCOUNT_CONFLICT,
    );
  }
}
