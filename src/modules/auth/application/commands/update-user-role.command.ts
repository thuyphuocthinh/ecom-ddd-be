import type { UserRole } from '@prisma/client';

export class UpdateUserRoleCommand {
  constructor(
    public readonly userId: string,
    public readonly role: UserRole,
    /** The administrator who asked: an administrator cannot lower their own role */
    public readonly actorId: string,
  ) {}
}
