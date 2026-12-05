import { Injectable, Logger } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { DomainException, UserErrorCodes } from '@/core/index.js';
import { GetMeQuery } from '../../../users/application/index.js';
import type { User } from '../../../users/domain/index.js';
import type {
  AuthUserContact,
  IAuthUserContactPort,
} from '../../application/ports/auth-user-contact.port.js';

@Injectable()
export class AuthUsersContactAdapter implements IAuthUserContactPort {
  private readonly logger = new Logger(AuthUsersContactAdapter.name);

  constructor(private readonly queryBus: QueryBus) {}

  async getContact(userId: string): Promise<AuthUserContact | null> {
    try {
      const user = await this.queryBus.execute<GetMeQuery, User>(
        new GetMeQuery(userId),
      );
      return {
        id: user.id,
        email: user.email,
      };
    } catch (error) {
      if (
        error instanceof DomainException &&
        error.code === UserErrorCodes.USER_NOT_FOUND.code
      ) {
        return null;
      }

      this.logger.warn(
        `Failed to resolve contact for user ${userId}: ${(error as Error).name}`,
      );
      throw error;
    }
  }
}
