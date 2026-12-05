import { ICommand } from '@nestjs/cqrs';
import type { AuthClientContext } from '../services/auth-client.types.js';

export class VerifyEmailCommand implements ICommand {
  constructor(
    public readonly email: string,
    public readonly code: string,
    public readonly password: string,
    public readonly client: AuthClientContext,
  ) {}
}
