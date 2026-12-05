import { Inject } from '@nestjs/common';
import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { HashUtil } from '@/core/utils/hash.util.js';
import {
  OAUTH_PROVIDER_REGISTRY,
  type IOAuthProviderRegistry,
} from '../../domain/index.js';
import { OAuthStateStore } from '../../infrastructure/index.js';
import { getConfiguredOAuthProvider } from './oauth-provider.helper.js';
import { StartOAuthCommand } from './start-oauth.command.js';

export interface StartOAuthResult {
  authorizeUrl: string;
  txId: string;
}

@CommandHandler(StartOAuthCommand)
export class StartOAuthHandler implements ICommandHandler<StartOAuthCommand> {
  constructor(
    @Inject(OAUTH_PROVIDER_REGISTRY)
    private readonly registry: IOAuthProviderRegistry,
    private readonly stateStore: OAuthStateStore,
  ) {}

  async execute(command: StartOAuthCommand): Promise<StartOAuthResult> {
    const provider = getConfiguredOAuthProvider(
      this.registry,
      command.provider,
    );

    const txId = HashUtil.generateUrlSafeToken();
    const state = HashUtil.generateUrlSafeToken();
    const nonce = HashUtil.generateUrlSafeToken();
    const codeVerifier = HashUtil.generateUrlSafeToken();
    const codeChallenge = HashUtil.pkceS256Challenge(codeVerifier);

    await this.stateStore.saveTransaction(txId, {
      provider: command.provider,
      state,
      nonce,
      codeVerifier,
      ...(command.deviceId ? { deviceId: command.deviceId } : {}),
    });

    const authorizeUrl = await provider.buildAuthorizeUrl({
      state,
      nonce,
      codeChallenge,
    });

    return { authorizeUrl, txId };
  }
}
