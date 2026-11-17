import { ICommand } from '@nestjs/cqrs';
import type { IClientInfo } from '@/core/index.js';

export class FacebookLoginCommand implements ICommand {
  constructor(
    public readonly accessToken: string,
    public readonly client: IClientInfo,
  ) {}
}
