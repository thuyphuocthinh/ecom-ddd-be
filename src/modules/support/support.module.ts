import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { UsersModule } from '../users/users.module.js';
import {
  SUPPORT_TICKET_PORT,
  SUPPORT_USER_CONTACT_PORT,
  SupportEmailNotifierService,
  SupportTicketService,
} from './application/index.js';
import { SUPPORT_TICKET_REPOSITORY } from './domain/index.js';
import {
  PrismaSupportTicketRepository,
  UsersSupportContactAdapter,
} from './infrastructure/index.js';
import {
  AdminSupportTicketController,
  SupportTicketController,
} from './presentation/index.js';

@Module({
  imports: [CqrsModule, UsersModule],
  controllers: [SupportTicketController, AdminSupportTicketController],
  providers: [
    {
      provide: SUPPORT_TICKET_REPOSITORY,
      useClass: PrismaSupportTicketRepository,
    },
    {
      provide: SUPPORT_USER_CONTACT_PORT,
      useClass: UsersSupportContactAdapter,
    },
    SupportEmailNotifierService,
    SupportTicketService,
    { provide: SUPPORT_TICKET_PORT, useExisting: SupportTicketService },
  ],
  exports: [SUPPORT_TICKET_PORT],
})
export class SupportModule {}
