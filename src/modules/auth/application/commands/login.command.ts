import { ICommand } from '@nestjs/cqrs';
import type { AuthClientContext } from '../services/auth-client.types.js';

export class LoginCommand implements ICommand {
  constructor(
    public readonly email: string,
    public readonly plainPassword: string,
    public readonly client: AuthClientContext,
  ) {}
}
