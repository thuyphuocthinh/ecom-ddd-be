import { Inject, Logger, ServiceUnavailableException } from '@nestjs/common';
import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { AuthErrorCodes } from '@/core/domain/exceptions/error-codes.js';
import { HashUtil } from '@/core/utils/hash.util.js';
import {
  AuthDomainException,
  OAUTH_PROVIDER_REGISTRY,
  type ExternalIdentity,
  type IOAuthProviderRegistry,
} from '../../domain/index.js';
import {
  GoogleTokenStore,
  OAuthStateStore,
} from '../../infrastructure/index.js';
import { CustomerSessionService } from '../services/customer-session.service.js';
import { SocialAccountResolver } from '../services/social-account-resolver.service.js';
import { CompleteOAuthCallbackCommand } from './complete-oauth-callback.command.js';
import { getConfiguredOAuthProvider } from './oauth-provider.helper.js';

export interface CompleteOAuthCallbackResult {
  redirectUrl: string;
}

const DOMAIN_ERROR_REDIRECT_MAP: Record<string, string> = {
  [AuthErrorCodes.GOOGLE_EMAIL_NOT_VERIFIED.code]: 'oauth_email_unverified',
  [AuthErrorCodes.GOOGLE_ACCOUNT_CONFLICT.code]: 'oauth_account_conflict',
  [AuthErrorCodes.FACEBOOK_ACCOUNT_CONFLICT.code]: 'oauth_account_conflict',
  [AuthErrorCodes.ACCOUNT_SUSPENDED.code]: 'oauth_account_suspended',
  [AuthErrorCodes.INVALID_GOOGLE_TOKEN.code]: 'oauth_invalid_token',
  [AuthErrorCodes.INVALID_FACEBOOK_TOKEN.code]: 'oauth_invalid_token',
};

@CommandHandler(CompleteOAuthCallbackCommand)
export class CompleteOAuthCallbackHandler implements ICommandHandler<CompleteOAuthCallbackCommand> {
  private readonly logger = new Logger(CompleteOAuthCallbackHandler.name);

  constructor(
    @Inject(OAUTH_PROVIDER_REGISTRY)
    private readonly registry: IOAuthProviderRegistry,
    private readonly stateStore: OAuthStateStore,
    private readonly googleTokens: GoogleTokenStore,
    private readonly resolver: SocialAccountResolver,
    private readonly customerSessions: CustomerSessionService,
  ) {}

  async execute(
    command: CompleteOAuthCallbackCommand,
  ): Promise<CompleteOAuthCallbackResult> {
    const provider = getConfiguredOAuthProvider(
      this.registry,
      command.provider,
    );

    let tx: Awaited<ReturnType<OAuthStateStore['consumeTransaction']>> = null;
    try {
      tx = command.txId
        ? await this.stateStore.consumeTransaction(command.txId)
        : null;
    } catch (error) {
      this.logger.error(
        `OAuth transaction lookup failed: ${(error as Error).name}`,
      );
      return this.errorRedirect(provider.frontendUrl, 'oauth_unavailable');
    }

    if (command.error) {
      return this.errorRedirect(provider.frontendUrl, 'oauth_denied');
    }

    if (
      !tx ||
      tx.provider !== command.provider ||
      !command.state ||
      !command.code ||
      !HashUtil.timingSafeEqual(tx.state, command.state)
    ) {
      return this.errorRedirect(provider.frontendUrl, 'oauth_invalid_state');
    }

    let claimedIdentity: ExternalIdentity | null = null;
    try {
      const identity = await provider.exchangeCode({
        code: command.code,
        codeVerifier: tx.codeVerifier,
        expectedNonce: tx.nonce,
      });

      if (identity.replayTokenId && identity.replayExpiresAt) {
        const claimed = await this.googleTokens.claim(
          identity.replayTokenId,
          identity.replayExpiresAt,
        );
        if (!claimed) {
          return this.errorRedirect(
            provider.frontendUrl,
            'oauth_invalid_token',
          );
        }
        claimedIdentity = identity;
      }

      const { user, isNewUser } = await this.resolver.resolve(identity);
      const tokens = await this.customerSessions.issue({
        user,
        client: {
          ...command.client,
          deviceId: command.client.deviceId ?? tx.deviceId,
        },
        isNewRegistration: isNewUser,
      });

      const exchangeCode = HashUtil.generateUrlSafeToken();
      await this.stateStore.saveExchangeCode(exchangeCode, {
        ...tokens,
        isNewUser,
      });

      return {
        redirectUrl: `${provider.frontendUrl}/auth/callback?code=${encodeURIComponent(exchangeCode)}`,
      };
    } catch (error) {
      if (
        claimedIdentity?.replayTokenId &&
        !(error instanceof AuthDomainException)
      ) {
        await this.googleTokens.release(claimedIdentity.replayTokenId);
      }
      return this.errorRedirect(provider.frontendUrl, this.mapSafeError(error));
    }
  }

  private errorRedirect(
    frontendUrl: string,
    safeError: string,
  ): CompleteOAuthCallbackResult {
    return {
      redirectUrl: `${frontendUrl}/auth/callback?error=${encodeURIComponent(safeError)}`,
    };
  }

  private mapSafeError(error: unknown): string {
    if (error instanceof AuthDomainException) {
      return DOMAIN_ERROR_REDIRECT_MAP[error.code] ?? 'oauth_unavailable';
    }
    if (error instanceof ServiceUnavailableException) {
      return 'oauth_unavailable';
    }
    this.logger.error(
      `OAuth callback failed unexpectedly: ${(error as Error)?.name ?? 'UnknownError'}`,
    );
    return 'oauth_unavailable';
  }
}
