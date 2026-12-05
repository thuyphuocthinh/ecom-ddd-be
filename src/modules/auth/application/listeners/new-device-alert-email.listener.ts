import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  EVENT_BUS,
  type IEventBus,
  type IntegrationEvent,
} from '@/core/index.js';
import {
  AUTH_NEW_DEVICE_LOGIN,
  TRUSTED_DEVICE_REPOSITORY,
  type ITrustedDeviceRepository,
} from '../../domain/index.js';
import {
  AUTH_USER_CONTACT_PORT,
  type IAuthUserContactPort,
} from '../ports/auth-user-contact.port.js';
import { AccountMailer } from '../services/account-mailer.service.js';

export const AUTH_NEW_DEVICE_EMAIL_CONSUMER = 'auth.new-device-alert-email';
const SYNTHETIC_FB_EMAIL_SUFFIX = '@facebook.ecom.vn';

interface NewDeviceLoginPayload {
  sessionId?: string;
  userId?: string;
  deviceName?: string;
  ipAddress?: string;
  occurredAt?: string;
}

@Injectable()
export class NewDeviceAlertEmailListener implements OnModuleInit {
  private readonly logger = new Logger(NewDeviceAlertEmailListener.name);

  constructor(
    @Inject(EVENT_BUS) private readonly bus: IEventBus,
    @Inject(TRUSTED_DEVICE_REPOSITORY)
    private readonly trustedDevices: ITrustedDeviceRepository,
    @Inject(AUTH_USER_CONTACT_PORT)
    private readonly userContacts: IAuthUserContactPort,
    private readonly accountMailer: AccountMailer,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe(
      { name: AUTH_NEW_DEVICE_EMAIL_CONSUMER, pattern: AUTH_NEW_DEVICE_LOGIN },
      (event) => this.handle(event),
    );
  }

  async handle(event: IntegrationEvent): Promise<void> {
    const data = (event.data ?? {}) as NewDeviceLoginPayload;
    if (!data.userId || !data.sessionId) return;

    const claimed = await this.trustedDevices.claimAlertInbox(
      AUTH_NEW_DEVICE_EMAIL_CONSUMER,
      event.id,
    );
    if (!claimed) return;

    try {
      const contact = await this.userContacts.getContact(data.userId);
      const email = contact?.email?.trim();
      if (!email || email.endsWith(SYNTHETIC_FB_EMAIL_SUFFIX)) return;

      const occurredAt = data.occurredAt
        ? new Date(data.occurredAt)
        : event.occurredAt;
      await this.accountMailer.sendNewDeviceLogin({
        email,
        sessionId: data.sessionId,
        deviceName: data.deviceName ?? 'Unknown device',
        ipAddress: data.ipAddress ?? '',
        occurredAt: Number.isNaN(occurredAt.getTime())
          ? new Date()
          : occurredAt,
      });
    } catch (error) {
      await this.trustedDevices
        .releaseAlertInbox(AUTH_NEW_DEVICE_EMAIL_CONSUMER, event.id)
        .catch(() => undefined);
      this.logger.warn(
        `Failed to process new-device alert ${event.id}: ${(error as Error).name}`,
      );
      throw error;
    }
  }
}
