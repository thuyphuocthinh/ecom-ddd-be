import type { TrustedDevice } from '../entities/trusted-device.entity.js';
import type { AuthOutboxEventDraft } from '../events/auth-outbox-events.js';

export const TRUSTED_DEVICE_REPOSITORY = Symbol('ITrustedDeviceRepository');

export interface ITrustedDeviceRepository {
  /**
   * Atomically registers a trusted device if absent or refreshes its metadata if already known.
   * When `alertOnNew` is provided and the device is newly inserted, writes the outbox event in
   * the same database transaction. Returns `true` when this call newly trusted the device.
   */
  recordVisit(
    device: TrustedDevice,
    alertOnNew?: AuthOutboxEventDraft,
  ): Promise<boolean>;

  /** Writes an outbox alert directly (for logins with no client deviceId). */
  enqueueAlert(event: AuthOutboxEventDraft): Promise<void>;

  /** Removes trusted device IDs for a user (e.g. when revoking an unfamiliar session). */
  untrustMany(userId: string, deviceIds: string[]): Promise<void>;

  /** Transactional inbox guard so at-least-once event delivery sends at most one alert email. */
  claimAlertInbox(source: string, messageId: string): Promise<boolean>;

  /** Releases an inbox claim when downstream email queuing fails so the broker can retry. */
  releaseAlertInbox(source: string, messageId: string): Promise<void>;
}
