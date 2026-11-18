import type { IClientInfo } from '@/core/index.js';

export class AdminLoginCommand {
  constructor(
    public readonly email: string,
    public readonly plainPassword: string,
    public readonly client: IClientInfo,
  ) {}
}
