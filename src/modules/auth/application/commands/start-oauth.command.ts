import { ICommand } from '@nestjs/cqrs';
import type { OAuthProviderKey } from '../../domain/index.js';

export class StartOAuthCommand implements ICommand {
  constructor(
    public readonly provider: OAuthProviderKey,
    public readonly deviceId?: string,
  ) {}
}
