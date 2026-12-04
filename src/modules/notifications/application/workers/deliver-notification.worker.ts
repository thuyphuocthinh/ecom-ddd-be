import { Inject, Injectable, OnModuleInit, Optional } from '@nestjs/common';
import {
  JOB_QUEUE,
  WEBSOCKET_DISPATCHER,
  type IJobQueue,
  type IWebSocketDispatcher,
} from '@/core/index.js';
import {
  NOTIFICATION_REPOSITORY,
  type INotificationRepository,
} from '../../domain/index.js';
import { NotificationViewMapper } from '../../presentation/mappers/notification-view.mapper.js';
import { NotificationWsEvent } from '../../presentation/realtime/notification-ws.events.js';
import {
  buildNotificationDrafts,
  DELIVER_NOTIFICATION_JOB,
  type DeliverNotificationJobData,
} from '../jobs/notification-jobs.js';

@Injectable()
export class DeliverNotificationWorker implements OnModuleInit {
  constructor(
    @Inject(JOB_QUEUE) private readonly jobs: IJobQueue,
    @Inject(NOTIFICATION_REPOSITORY)
    private readonly notifications: INotificationRepository,
    @Optional()
    @Inject(WEBSOCKET_DISPATCHER)
    private readonly wsDispatcher?: IWebSocketDispatcher,
  ) {}

  onModuleInit(): void {
    this.jobs.register(DELIVER_NOTIFICATION_JOB, (data) => this.handle(data));
  }

  async handle(data: DeliverNotificationJobData): Promise<void> {
    const drafts = buildNotificationDrafts(data.userIds, data.template);
    if (drafts.length === 0) return;

    const inserted =
      await this.notifications.insertManyReturningInserted(drafts);
    for (const notification of inserted) {
      this.wsDispatcher?.emitToUser(
        notification.userId,
        NotificationWsEvent.NEW,
        { notification: NotificationViewMapper.toView(notification) },
      );
    }
  }
}
