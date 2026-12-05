const DEVICE_NAME_MAX_LENGTH = 255;
const IP_ADDRESS_MAX_LENGTH = 64;
const UNKNOWN_DEVICE = 'Unknown device';

/**
 * Strips control characters from client User-Agent strings before storing or displaying them.
 */
export function sanitizeDeviceName(rawUserAgent: string): string {
  const cleaned = Array.from(rawUserAgent)
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code >= 0x20 && code !== 0x7f;
    })
    .join('')
    .trim()
    .slice(0, DEVICE_NAME_MAX_LENGTH);

  return cleaned || UNKNOWN_DEVICE;
}

export interface TrustedDeviceProps {
  id: string;
  userId: string;
  deviceId: string;
  deviceName: string;
  ipAddress: string;
  trustedAt: Date;
  lastSeenAt: Date;
}

/** A browser or device remembered as trusted for a Customer account. */
export class TrustedDevice {
  readonly id: string;
  readonly userId: string;
  readonly deviceId: string;
  readonly trustedAt: Date;

  deviceName: string;
  ipAddress: string;
  lastSeenAt: Date;

  constructor(props: TrustedDeviceProps) {
    this.id = props.id;
    this.userId = props.userId;
    this.deviceId = props.deviceId;
    this.deviceName = props.deviceName;
    this.ipAddress = props.ipAddress;
    this.trustedAt = props.trustedAt;
    this.lastSeenAt = props.lastSeenAt;
  }

  static trust(params: {
    id: string;
    userId: string;
    deviceId: string;
    userAgent: string;
    ipAddress: string;
    now: Date;
  }): TrustedDevice {
    return new TrustedDevice({
      id: params.id,
      userId: params.userId,
      deviceId: params.deviceId,
      deviceName: sanitizeDeviceName(params.userAgent),
      ipAddress: params.ipAddress.slice(0, IP_ADDRESS_MAX_LENGTH),
      trustedAt: params.now,
      lastSeenAt: params.now,
    });
  }

  recordVisit(params: {
    userAgent: string;
    ipAddress: string;
    now: Date;
  }): void {
    this.deviceName = sanitizeDeviceName(params.userAgent);
    this.ipAddress = params.ipAddress.slice(0, IP_ADDRESS_MAX_LENGTH);
    this.lastSeenAt = params.now;
  }
}
