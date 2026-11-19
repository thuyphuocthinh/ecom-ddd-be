import { ICommand } from '@nestjs/cqrs';
import { UserRole } from '@prisma/client';

export class AdminCreateStaffCommand implements ICommand {
  constructor(
    public readonly email: string,
    public readonly displayName: string,
    public readonly role: UserRole,
    public readonly adminId: string,
  ) {}
}
