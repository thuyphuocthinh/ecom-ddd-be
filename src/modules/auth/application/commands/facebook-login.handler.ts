import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { CredentialProvider } from '@prisma/client';
import { AuthErrorCodes } from '@/core/domain/exceptions/error-codes.js';
import { FacebookIdentityService } from '../services/facebook-identity.service.js';
import { CustomerSessionService } from '../services/customer-session.service.js';
import { SocialAccountResolver } from '../services/social-account-resolver.service.js';
import { FacebookLoginCommand } from './facebook-login.command.js';

export interface FacebookLoginResult {
  accessToken: string;
  refreshToken: string;
  isNewUser: boolean;
}

/**
 * Logs a person in with a Facebook User Access Token (legacy/SDK flow).
 * Delegates account resolution to `SocialAccountResolver`.
 */
@CommandHandler(FacebookLoginCommand)
export class FacebookLoginHandler implements ICommandHandler<FacebookLoginCommand> {
  constructor(
    private readonly identities: FacebookIdentityService,
    private readonly resolver: SocialAccountResolver,
    private readonly customerSessions: CustomerSessionService,
  ) {}

  async execute(command: FacebookLoginCommand): Promise<FacebookLoginResult> {
    const identity = await this.identities.authenticate(command.accessToken);

    const { user, isNewUser } = await this.resolver.resolve({
      provider: CredentialProvider.FACEBOOK,
      providerUserId: identity.id,
      email: identity.email,
      emailVerified: Boolean(identity.email),
      fallbackEmail: `fb_${identity.id}@facebook.ecom.vn`,
      displayName: identity.name,
      avatarUrl: identity.picture,
      conflictError: AuthErrorCodes.FACEBOOK_ACCOUNT_CONFLICT,
    });
    const tokens = await this.customerSessions.issue({
      user,
      client: command.client,
      isNewRegistration: isNewUser,
    });
    return { ...tokens, isNewUser };
  }
}
