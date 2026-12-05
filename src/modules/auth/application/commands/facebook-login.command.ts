import { ICommand } from '@nestjs/cqrs';
import type { AuthClientContext } from '../services/auth-client.types.js';

export class FacebookLoginCommand implements ICommand {
  constructor(
    public readonly accessToken: string,
    public readonly client: AuthClientContext,
  ) {}
}
