import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { CredentialProvider } from '@prisma/client';
import { AuthErrorCodes } from '@/core/domain/exceptions/error-codes.js';
import { AuthDomainException } from '../../domain/index.js';
import { GoogleIdentityService } from '../services/google-identity.service.js';
import { CustomerSessionService } from '../services/customer-session.service.js';
import { SocialAccountResolver } from '../services/social-account-resolver.service.js';
import { GoogleLoginCommand } from './google-login.command.js';

export interface GoogleLoginResult {
  accessToken: string;
  refreshToken: string;
  isNewUser: boolean;
}

/**
 * Logs a person in with a Google ID token (legacy/mobile GIS flow).
 * Delegates account resolution (sub -> verified email auto-link -> create) to `SocialAccountResolver`.
 */
@CommandHandler(GoogleLoginCommand)
export class GoogleLoginHandler implements ICommandHandler<GoogleLoginCommand> {
  constructor(
    private readonly identities: GoogleIdentityService,
    private readonly resolver: SocialAccountResolver,
    private readonly customerSessions: CustomerSessionService,
  ) {}

  async execute(command: GoogleLoginCommand): Promise<GoogleLoginResult> {
    const identity = await this.identities.authenticate(
      command.idToken,
      command.nonce,
    );

    try {
      const { user, isNewUser } = await this.resolver.resolve({
        provider: CredentialProvider.GOOGLE,
        providerUserId: identity.sub,
        email: identity.email,
        emailVerified: identity.emailVerified,
        displayName: identity.name,
        avatarUrl: identity.picture,
        conflictError: AuthErrorCodes.GOOGLE_ACCOUNT_CONFLICT,
      });
      const tokens = await this.customerSessions.issue({
        user,
        client: command.client,
        isNewRegistration: isNewUser,
      });
      return { ...tokens, isNewUser };
    } catch (error) {
      // Not the person's fault (the database, say): give the token back so the same token can be
      // used again, instead of telling them it is invalid. A refusal that is about the account
      // (a conflict) keeps the token used.
      if (!(error instanceof AuthDomainException)) {
        await this.identities.release(identity);
      }
      throw error;
    }
  }
}
