import { ICommand } from '@nestjs/cqrs';
import type { OAuthProviderKey } from '../../domain/index.js';
import type { AuthClientContext } from '../services/auth-client.types.js';

export class CompleteOAuthCallbackCommand implements ICommand {
  constructor(
    public readonly provider: OAuthProviderKey,
    public readonly code: string | undefined,
    public readonly state: string | undefined,
    public readonly error: string | undefined,
    public readonly txId: string | undefined,
    public readonly client: AuthClientContext,
  ) {}
}
