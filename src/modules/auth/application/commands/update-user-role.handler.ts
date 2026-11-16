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
 * Updates a user's role and immediately invalidates their old access tokens
 * by incrementing their token version in Redis.
 *
 * Rules:
 *  - An administrator or super administrator cannot change their own role (AUTH-022 CANNOT_DEMOTE_SELF).
 *  - A SUPER_ADMIN cannot be demoted unless by another SUPER_ADMIN (or cannot be demoted at all via API).
 *  - Changing to the current role is a no-op.
 *  - Updating role calls `userRepo.setRole` and immediately increments the user's tokenVersion in Redis
 *    so any outstanding Access Tokens are rejected with 401 on their next request.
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
    const { userId, role, actorId } = command;

    const target = await this.userRepo.findById(userId);
    if (!target) {
      throw new UserDomainException(UserErrorCodes.USER_NOT_FOUND);
    }

    // If role is unchanged, done
    if (target.role === role) {
      return;
    }

    if (userId === actorId) {
      throw new AuthDomainException(AuthErrorCodes.CANNOT_DEMOTE_SELF);
    }

    // Protect SUPER_ADMIN / ADMIN from unauthorized demotion by non-SUPER_ADMIN
    if (
      (target.role === UserRole.SUPER_ADMIN ||
        target.role === UserRole.ADMIN) &&
      role !== target.role
    ) {
      const actor = await this.userRepo.findById(actorId);
      if (
        !actor ||
        (actor.role !== UserRole.SUPER_ADMIN && actor.role !== UserRole.ADMIN)
      ) {
        throw new AuthDomainException(AuthErrorCodes.ADMIN_CANNOT_BE_DEMOTED);
      }
    }

    const updated = await this.userRepo.setRole(userId, role);
    if (!updated) {
      throw new UserDomainException(UserErrorCodes.USER_NOT_FOUND);
    }

    await this.endOldAccessTokens(userId);
    this.logger.log(
      `User ${userId} role changed from ${target.role} to ${role} by ${actorId}`,
    );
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
