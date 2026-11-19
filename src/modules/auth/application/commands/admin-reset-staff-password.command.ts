import { ICommand } from '@nestjs/cqrs';

export class AdminResetStaffPasswordCommand implements ICommand {
  constructor(
    public readonly staffId: string,
    public readonly newPassword: string,
    public readonly adminId: string,
  ) {}
}
