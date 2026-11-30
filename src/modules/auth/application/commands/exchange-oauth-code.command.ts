import { ICommand } from '@nestjs/cqrs';

export class ExchangeOAuthCodeCommand implements ICommand {
  constructor(public readonly code: string) {}
}
