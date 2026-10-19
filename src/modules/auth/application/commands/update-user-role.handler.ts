import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Logger, ServiceUnavailableException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { UpdateUserRoleCommand } from './update-user-role.command.js';
import {
  AuthErrorCodes,
  UserErrorCodes,
} from '@/core/domain/exceptions/error-codes.js';
import {
  UserDomainException,
  type IUserRepository as IUserRepositoryType,
} from '../../../users/domain/index.js';
import { AuthDomainException } from '../../domain/index.js';
import { TokenStore } from '../../infrastructure/index.js';

/**
 * Makes a customer an administrator, and makes the new role count straight away. The API only
 * promotes: an administrator's role is never lowered here, not by themselves and not by another
 * administrator (that is done in the database, rarely, by whoever runs the system).
 *
 *  - Asking for ADMIN saves the role and raises the user's token version. The guards trust the
 *    role written in the access token and never look at the database, so without this the new
 *    administrator would have to log in again before the role worked. After the version goes up,
 *    the tokens handed out before get a 401, the client trades its refresh token for a new pair,
 *    and that pair carries the new role. The sessions stay open.
 *  - Asking for CUSTOMER changes nothing: it is already true for a customer (answer: done), and
 *    for an administrator it is refused (AUTH-022 for oneself, AUTH-023 for another).
 *
 * Both steps of promoting are safe to repeat: if Redis fails after the role is saved the answer
 * is 503, and asking again saves the role again and raises the version again.
 */
@CommandHandler(UpdateUserRoleCommand)
export class UpdateUserRoleHandler implements ICommandHandler<UpdateUserRoleCommand> {
  private readonly logger = new Logger(UpdateUserRoleHandler.name);

  constructor(
    @Inject('IUserRepository')
    private readonly userRepo: IUserRepositoryType,
    private readonly tokenStore: TokenStore,
  ) {}

  async execute(command: UpdateUserRoleCommand): Promise<void> {
    if (command.role === UserRole.ADMIN) return this.promote(command);
    return this.refuseLoweringAnAdministrator(command);
  }

  private async promote({
    userId,
    actorId,
  }: UpdateUserRoleCommand): Promise<void> {
    const found = await this.userRepo.setRole(userId, UserRole.ADMIN);
    if (!found) throw new UserDomainException(UserErrorCodes.USER_NOT_FOUND);

    await this.endOldAccessTokens(userId);

    this.logger.log(`User ${userId} made ADMIN by ${actorId}`);
  }

  private async refuseLoweringAnAdministrator({
    userId,
    actorId,
  }: UpdateUserRoleCommand): Promise<void> {
    const target = await this.userRepo.findById(userId);
    if (!target) throw new UserDomainException(UserErrorCodes.USER_NOT_FOUND);

    if (target.role === UserRole.ADMIN) {
      throw new AuthDomainException(
        userId === actorId
          ? AuthErrorCodes.CANNOT_DEMOTE_SELF
          : AuthErrorCodes.ADMIN_CANNOT_BE_DEMOTED,
      );
    }
    // Already a customer: nothing to change
  }

  private async endOldAccessTokens(userId: string): Promise<void> {
    try {
      await this.tokenStore.bumpTokenVersion(userId);
    } catch (error: any) {
      this.logger.error(
        `User ${userId} has a new role but the old access tokens could not be ended: ${error.message}`,
      );
      throw new ServiceUnavailableException(
        'The role is changed but the old tokens are not ended yet; repeat the request',
      );
    }
  }
}
