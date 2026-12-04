import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  EVENT_BUS,
  JOB_QUEUE,
  type IEventBus,
  type IJobQueue,
  type IntegrationEvent,
} from '@/core/index.js';
import {
  NOTIFICATION_RECIPIENT_PORT,
  type INotificationRecipientPort,
} from '../../domain/index.js';
import { NotificationHandlerRegistry } from '../handlers/notification-handler.registry.js';
import {
  DELIVER_NOTIFICATION_JOB,
  FANOUT_BATCH_SIZE,
  FANOUT_NOTIFICATION_JOB,
} from '../jobs/notification-jobs.js';

export const NOTIFICATION_EVENT_SUBSCRIPTIONS = [
  { name: 'notifications.order-events', pattern: 'order.*' },
  { name: 'notifications.payment-events', pattern: 'payment.*' },
  { name: 'notifications.support-events', pattern: 'support.*' },
  { name: 'notifications.voucher-events', pattern: 'voucher.*' },
] as const;

@Injectable()
export class NotificationEventsListener implements OnModuleInit {
  private readonly logger = new Logger(NotificationEventsListener.name);

  constructor(
    @Inject(EVENT_BUS) private readonly bus: IEventBus,
    @Inject(JOB_QUEUE) private readonly jobs: IJobQueue,
    @Inject(NOTIFICATION_RECIPIENT_PORT)
    private readonly recipients: INotificationRecipientPort,
    private readonly registry: NotificationHandlerRegistry,
  ) {}

  onModuleInit(): void {
    for (const subscription of NOTIFICATION_EVENT_SUBSCRIPTIONS) {
      this.bus.subscribe(subscription, (event) =>
        this.handleEvent(subscription.name, event),
      );
    }
  }

  async handleEvent(source: string, event: IntegrationEvent): Promise<void> {
    const handler = this.registry.get(event.name);
    if (!handler) return;

    const claimed = await this.recipients.claimInboxMessage(source, event.id);
    if (!claimed) {
      this.logger.debug(
        `Duplicate event ${event.id} (${event.name}) skipped for ${source}`,
      );
      return;
    }

    try {
      const plans = await handler.handle(event);
      for (const plan of plans) {
        if (plan.mode === 'DIRECT') {
          if (plan.userIds.length === 0) continue;
          await this.jobs.enqueue(DELIVER_NOTIFICATION_JOB, {
            userIds: [...plan.userIds],
            template: plan.template,
          });
          continue;
        }

        await this.jobs.enqueue(FANOUT_NOTIFICATION_JOB, {
          afterUserId: null,
          batchSize: FANOUT_BATCH_SIZE,
          template: plan.template,
        });
      }
    } catch (error) {
      await this.recipients
        .releaseInboxMessage(source, event.id)
        .catch(() => undefined);
      throw error;
    }
  }
}
