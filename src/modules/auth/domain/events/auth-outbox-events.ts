import { randomUUID } from 'node:crypto';

export interface AuthOutboxEventDraft {
  id: string;
  type: string;
  aggregateId: string;
  payload: Record<string, unknown>;
}

export const AUTH_NEW_DEVICE_LOGIN = 'auth.new_device_login';

/**
 * Plain JSON outbox payload when a customer logs in from an untrusted device.
 * Deliberately excludes PII such as email address; listeners resolve contact details when delivering.
 */
export function newDeviceLoginOutboxEvent(params: {
  sessionId: string;
  userId: string;
  deviceName: string;
  ipAddress: string;
  occurredAt: Date;
}): AuthOutboxEventDraft {
  return {
    id: randomUUID(),
    type: AUTH_NEW_DEVICE_LOGIN,
    aggregateId: params.sessionId,
    payload: {
      sessionId: params.sessionId,
      userId: params.userId,
      deviceName: params.deviceName,
      ipAddress: params.ipAddress,
      occurredAt: params.occurredAt.toISOString(),
    },
  };
}
