import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  newDeviceLoginOutboxEvent,
  TRUSTED_DEVICE_REPOSITORY,
  TrustedDevice,
  type ITrustedDeviceRepository,
} from '../../domain/index.js';

const CUSTOMER_ROLE = 'CUSTOMER';

export interface RecordCustomerLoginDeviceInput {
  userId: string;
  role: string;
  sessionId: string;
  deviceId?: string;
  userAgent: string;
  deviceName: string;
  ipAddress: string;
  now: Date;
  isNewRegistration: boolean;
}

@Injectable()
export class CustomerDeviceTrustService {
  private readonly logger = new Logger(CustomerDeviceTrustService.name);

  constructor(
    @Inject(TRUSTED_DEVICE_REPOSITORY)
    private readonly trustedDevices: ITrustedDeviceRepository,
  ) {}

  async recordLogin(input: RecordCustomerLoginDeviceInput): Promise<void> {
    if (input.role !== CUSTOMER_ROLE) return;

    const alertDraft = input.isNewRegistration
      ? undefined
      : newDeviceLoginOutboxEvent({
          sessionId: input.sessionId,
          userId: input.userId,
          deviceName: input.deviceName,
          ipAddress: input.ipAddress,
          occurredAt: input.now,
        });

    if (!input.deviceId) {
      if (alertDraft) {
        await this.trustedDevices.enqueueAlert(alertDraft);
      }
      return;
    }

    const device = TrustedDevice.trust({
      id: randomUUID(),
      userId: input.userId,
      deviceId: input.deviceId,
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
      now: input.now,
    });
    await this.trustedDevices.recordVisit(device, alertDraft);
  }

  async untrustDevices(userId: string, deviceIds: string[]): Promise<void> {
    const unique = [...new Set(deviceIds.filter(Boolean))];
    if (unique.length === 0) return;
    await this.trustedDevices.untrustMany(userId, unique);
  }

  async recordLoginSafely(
    input: RecordCustomerLoginDeviceInput,
  ): Promise<void> {
    try {
      await this.recordLogin(input);
    } catch (error) {
      // Never block a valid customer login if trust tracking/outbox write fails.
      this.logger.error(
        `Customer device trust check failed: ${(error as Error).name}`,
      );
    }
  }
}
