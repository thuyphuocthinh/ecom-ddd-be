import type { NotificationPayload } from '../notification-payload.js';
import type {
  NotificationCategory,
  NotificationScope,
  NotificationTargetType,
  NotificationType,
} from '../notification.constants.js';

export interface NotificationProps {
  id: string;
  userId: string;
  scope: NotificationScope;
  category: NotificationCategory | string;
  type: NotificationType | string;
  targetType: NotificationTargetType | string;
  targetId: string;
  title: string;
  body: string;
  payload: NotificationPayload | Record<string, unknown>;
  dedupeKey: string | null;
  readAt: Date | null;
  createdAt: Date;
}

export interface CreateNotificationDraft {
  id: string;
  userId: string;
  scope: NotificationScope;
  category: NotificationCategory | string;
  type: NotificationType | string;
  targetType: NotificationTargetType | string;
  targetId: string;
  title: string;
  body: string;
  payload: NotificationPayload | Record<string, unknown>;
  dedupeKey: string | null;
}

export class Notification {
  private constructor(
    public readonly id: string,
    public readonly userId: string,
    public readonly scope: NotificationScope,
    public readonly category: string,
    public readonly type: string,
    public readonly targetType: string,
    public readonly targetId: string,
    public readonly title: string,
    public readonly body: string,
    public readonly payload: Record<string, unknown>,
    public readonly dedupeKey: string | null,
    public readonly readAt: Date | null,
    public readonly createdAt: Date,
  ) {}

  static reconstitute(props: NotificationProps): Notification {
    return new Notification(
      props.id,
      props.userId,
      props.scope,
      props.category,
      props.type,
      props.targetType,
      props.targetId,
      props.title,
      props.body,
      props.payload as Record<string, unknown>,
      props.dedupeKey,
      props.readAt,
      props.createdAt,
    );
  }
}
