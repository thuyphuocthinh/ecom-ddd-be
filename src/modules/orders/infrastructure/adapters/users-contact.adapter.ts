import { Injectable, Logger } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { GetMeQuery } from '../../../users/application/index.js';
import type { User } from '../../../users/domain/index.js';
import type {
  CustomerContactDto,
  ICustomerContactPort,
} from '../../application/ports/customer-contact.port.js';

@Injectable()
export class UsersContactAdapter implements ICustomerContactPort {
  private readonly logger = new Logger(UsersContactAdapter.name);

  constructor(private readonly queryBus: QueryBus) {}

  async getContact(userId: string): Promise<CustomerContactDto | null> {
    try {
      const user = await this.queryBus.execute<GetMeQuery, User>(
        new GetMeQuery(userId),
      );
      if (!user) return null;

      return {
        userId: user.id,
        email: user.email,
        displayName: user.displayName?.trim() || 'Quý khách',
      };
    } catch (error) {
      this.logger.error(
        `Could not resolve contact for user ${userId}: ${(error as Error).message}`,
      );
      return null;
    }
  }
}
