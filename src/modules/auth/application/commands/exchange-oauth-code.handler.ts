import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { AuthErrorCodes } from '@/core/domain/exceptions/error-codes.js';
import { AuthDomainException } from '../../domain/index.js';
import { OAuthStateStore } from '../../infrastructure/index.js';
import { ExchangeOAuthCodeCommand } from './exchange-oauth-code.command.js';

export interface ExchangeOAuthCodeResult {
  accessToken: string;
  refreshToken: string;
  isNewUser: boolean;
}

@CommandHandler(ExchangeOAuthCodeCommand)
export class ExchangeOAuthCodeHandler implements ICommandHandler<ExchangeOAuthCodeCommand> {
  constructor(private readonly stateStore: OAuthStateStore) {}

  async execute(
    command: ExchangeOAuthCodeCommand,
  ): Promise<ExchangeOAuthCodeResult> {
    const payload = await this.stateStore.consumeExchangeCode(command.code);
    if (!payload) {
      throw new AuthDomainException(AuthErrorCodes.INVALID_GOOGLE_TOKEN);
    }
    return {
      accessToken: payload.accessToken,
      refreshToken: payload.refreshToken,
      isNewUser: payload.isNewUser,
    };
  }
}
