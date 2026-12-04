import { Inject, Injectable, OnModuleInit, Optional } from '@nestjs/common';
import {
  JOB_QUEUE,
  WEBSOCKET_DISPATCHER,
  type IJobQueue,
  type IWebSocketDispatcher,
} from '@/core/index.js';
import {
  NOTIFICATION_RECIPIENT_PORT,
  NOTIFICATION_REPOSITORY,
  type INotificationRecipientPort,
  type INotificationRepository,
} from '../../domain/index.js';
import { NotificationViewMapper } from '../../presentation/mappers/notification-view.mapper.js';
import { NotificationWsEvent } from '../../presentation/realtime/notification-ws.events.js';
import {
  buildNotificationDrafts,
  FANOUT_BATCH_SIZE,
  FANOUT_NOTIFICATION_JOB,
  type FanoutNotificationJobData,
} from '../jobs/notification-jobs.js';

@Injectable()
export class FanoutNotificationWorker implements OnModuleInit {
  constructor(
    @Inject(JOB_QUEUE) private readonly jobs: IJobQueue,
    @Inject(NOTIFICATION_RECIPIENT_PORT)
    private readonly recipients: INotificationRecipientPort,
    @Inject(NOTIFICATION_REPOSITORY)
    private readonly notifications: INotificationRepository,
    @Optional()
    @Inject(WEBSOCKET_DISPATCHER)
    private readonly wsDispatcher?: IWebSocketDispatcher,
  ) {}

  onModuleInit(): void {
    this.jobs.register(FANOUT_NOTIFICATION_JOB, (data) => this.handle(data));
  }

  async handle(data: FanoutNotificationJobData): Promise<void> {
    const batchSize = data.batchSize > 0 ? data.batchSize : FANOUT_BATCH_SIZE;
    const userIds = await this.recipients.listActiveCustomerIdsBatch({
      afterUserId: data.afterUserId,
      limit: batchSize,
    });
    if (userIds.length === 0) return;

    const drafts = buildNotificationDrafts(userIds, data.template);
    const inserted =
      await this.notifications.insertManyReturningInserted(drafts);
    for (const notification of inserted) {
      this.wsDispatcher?.emitToUser(
        notification.userId,
        NotificationWsEvent.NEW,
        { notification: NotificationViewMapper.toView(notification) },
      );
    }

    if (userIds.length === batchSize) {
      await this.jobs.enqueue(FANOUT_NOTIFICATION_JOB, {
        afterUserId: userIds[userIds.length - 1],
        batchSize,
        template: data.template,
      });
    }
  }
}
