import { defineJob, snowflake } from '@/core/index.js';
import type { CreateNotificationDraft } from '../../domain/index.js';
import type { NotificationContentTemplate } from '../handlers/notification-event-handler.interface.js';

export const FANOUT_BATCH_SIZE = 500;

export interface DeliverNotificationJobData {
  userIds: string[];
  template: NotificationContentTemplate;
}

export interface FanoutNotificationJobData {
  afterUserId: string | null;
  batchSize: number;
  template: NotificationContentTemplate;
}

export const DELIVER_NOTIFICATION_JOB = defineJob<DeliverNotificationJobData>({
  name: 'notifications-deliver',
  retryDelaysMs: [1_000, 5_000, 30_000],
  concurrency: 10,
});

export const FANOUT_NOTIFICATION_JOB = defineJob<FanoutNotificationJobData>({
  name: 'notifications-fanout',
  retryDelaysMs: [2_000, 10_000, 60_000],
  concurrency: 2,
});

export function buildNotificationDrafts(
  userIds: readonly string[],
  template: NotificationContentTemplate,
): CreateNotificationDraft[] {
  const uniqueUserIds = [
    ...new Set(userIds.filter((id) => id.trim().length > 0)),
  ];
  return uniqueUserIds.map((userId) => ({
    id: `ntf_${snowflake.nextId()}`,
    userId,
    scope: template.scope,
    category: template.category,
    type: template.type,
    targetType: template.targetType,
    targetId: template.targetId,
    title: template.title,
    body: template.body,
    payload: template.payload,
    dedupeKey: template.dedupeKey,
  }));
}
