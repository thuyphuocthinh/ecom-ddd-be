import { ICommand } from '@nestjs/cqrs';
import type { AuthClientContext } from '../services/auth-client.types.js';

export class GoogleLoginCommand implements ICommand {
  constructor(
    public readonly idToken: string,
    public readonly nonce: string | undefined,
    public readonly client: AuthClientContext,
  ) {}
}
