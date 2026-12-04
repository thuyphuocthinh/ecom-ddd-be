import type { IntegrationEvent } from '@/core/index.js';
import type {
  NotificationCategory,
  NotificationScope,
  NotificationTargetType,
  NotificationType,
} from '../../domain/index.js';
import type {
  INotificationEventHandler,
  NotificationContentTemplate,
  NotificationDispatchPlan,
} from './notification-event-handler.interface.js';

export interface NotificationCopy {
  title: string;
  body: string;
}

export interface DirectPlanInput {
  eventId: string;
  scope: NotificationScope;
  userIds: readonly string[];
  type: NotificationType;
  targetId: string;
  copy: NotificationCopy;
  payload: Record<string, unknown>;
  dedupeKey?: string;
}

export interface FanoutPlanInput {
  eventId: string;
  scope: NotificationScope;
  type: NotificationType;
  targetId: string;
  copy: NotificationCopy;
  payload: Record<string, unknown>;
  dedupeKey?: string;
}

/**
 * Template Method cho mọi Strategy trong NotificationHandlerRegistry:
 * - Validate `event.data`
 * - Parse context đúng 1 lần qua `parseContext(...)`
 * - Dựng plan kèm `dedupeKey = "<eventId>:<scope>"` và tự bỏ qua nhánh rỗng người nhận.
 */
export abstract class BaseNotificationHandler<
  TCtx,
> implements INotificationEventHandler {
  abstract readonly eventNames: readonly string[];
  protected abstract readonly category: NotificationCategory;
  protected abstract readonly targetType: NotificationTargetType;

  async handle(event: IntegrationEvent): Promise<NotificationDispatchPlan[]> {
    const data =
      event.data && typeof event.data === 'object'
        ? (event.data as Record<string, unknown>)
        : null;
    if (!data) return [];

    const ctx = this.parseContext(event.name, data);
    if (!ctx) return [];

    return this.dispatch(event.id, event.name, ctx);
  }

  protected abstract parseContext(
    eventName: string,
    data: Record<string, unknown>,
  ): TCtx | null;

  protected abstract dispatch(
    eventId: string,
    eventName: string,
    ctx: TCtx,
  ): Promise<NotificationDispatchPlan[]> | NotificationDispatchPlan[];

  protected directPlan(
    input: DirectPlanInput,
  ): NotificationDispatchPlan | null {
    if (input.userIds.length === 0) return null;
    return {
      mode: 'DIRECT',
      userIds: input.userIds,
      template: this.buildTemplate(input),
    };
  }

  protected fanoutPlan(input: FanoutPlanInput): NotificationDispatchPlan {
    return {
      mode: 'FANOUT_CUSTOMERS',
      template: this.buildTemplate(input),
    };
  }

  protected collectPlans(
    ...plans: ReadonlyArray<NotificationDispatchPlan | null | undefined>
  ): NotificationDispatchPlan[] {
    return plans.filter((p): p is NotificationDispatchPlan => p != null);
  }

  private buildTemplate(opts: {
    eventId: string;
    scope: NotificationScope;
    type: NotificationType;
    targetId: string;
    copy: NotificationCopy;
    payload: Record<string, unknown>;
    dedupeKey?: string;
  }): NotificationContentTemplate {
    return {
      scope: opts.scope,
      category: this.category,
      type: opts.type,
      targetType: this.targetType,
      targetId: opts.targetId,
      title: opts.copy.title,
      body: opts.copy.body,
      payload: opts.payload,
      dedupeKey: opts.dedupeKey ?? `${opts.eventId}:${opts.scope}`,
    };
  }
}
