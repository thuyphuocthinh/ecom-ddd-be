import type { IntegrationEvent } from '@/core/index.js';
import type {
  NotificationCategory,
  NotificationScope,
  NotificationTargetType,
  NotificationType,
} from '../../domain/index.js';

export interface NotificationContentTemplate {
  scope: NotificationScope;
  category: NotificationCategory;
  type: NotificationType;
  targetType: NotificationTargetType;
  targetId: string;
  title: string;
  body: string;
  payload: Record<string, unknown>;
  /** Dedupe key theo cặp (userId, dedupeKey): "<eventId>:<scope>" */
  dedupeKey: string;
}

export type NotificationDispatchPlan =
  | {
      mode: 'DIRECT';
      userIds: readonly string[];
      template: NotificationContentTemplate;
    }
  | {
      mode: 'FANOUT_CUSTOMERS';
      template: NotificationContentTemplate;
    };

export interface INotificationEventHandler {
  /** Các routing key mà handler này xử lý (vd: ['order.created', 'order.shipped']) */
  readonly eventNames: readonly string[];
  handle(event: IntegrationEvent): Promise<NotificationDispatchPlan[]>;
}
