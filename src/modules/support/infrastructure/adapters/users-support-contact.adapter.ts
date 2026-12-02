import { Injectable, Logger } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { GetMeQuery } from '../../../users/application/index.js';
import type { User } from '../../../users/domain/index.js';
import type {
  ISupportUserContactPort,
  SupportUserContact,
} from '../../application/ports/support-user-contact.port.js';

@Injectable()
export class UsersSupportContactAdapter implements ISupportUserContactPort {
  private readonly logger = new Logger(UsersSupportContactAdapter.name);

  constructor(private readonly queryBus: QueryBus) {}

  async getContact(userId: string): Promise<SupportUserContact | null> {
    try {
      const user = await this.queryBus.execute<GetMeQuery, User>(
        new GetMeQuery(userId),
      );
      if (!user) return null;
      return {
        id: user.id,
        displayName: user.displayName?.trim() || user.email || 'Người dùng',
        email: user.email,
      };
    } catch (error) {
      this.logger.warn(
        `Could not resolve user contact ${userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }
}
