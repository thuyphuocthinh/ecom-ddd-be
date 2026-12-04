import { Inject, Injectable } from '@nestjs/common';
import type { INotificationEventHandler } from './notification-event-handler.interface.js';

export const NOTIFICATION_EVENT_HANDLERS = Symbol(
  'NOTIFICATION_EVENT_HANDLERS',
);

@Injectable()
export class NotificationHandlerRegistry {
  private readonly handlers = new Map<string, INotificationEventHandler>();

  constructor(
    @Inject(NOTIFICATION_EVENT_HANDLERS)
    handlers: readonly INotificationEventHandler[],
  ) {
    for (const handler of handlers) {
      for (const eventName of handler.eventNames) {
        if (this.handlers.has(eventName)) {
          throw new Error(
            `Duplicate notification handler registered for event "${eventName}"`,
          );
        }
        this.handlers.set(eventName, handler);
      }
    }
  }

  get(eventName: string): INotificationEventHandler | undefined {
    return this.handlers.get(eventName);
  }
}
