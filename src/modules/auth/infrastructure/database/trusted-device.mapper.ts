import type { TrustedDevice as PrismaTrustedDevice } from '@prisma/client';
import { TrustedDevice } from '../../domain/index.js';

export class TrustedDeviceMapper {
  static toDomain(row: PrismaTrustedDevice): TrustedDevice {
    return new TrustedDevice({
      id: row.id,
      userId: row.userId,
      deviceId: row.deviceId,
      deviceName: row.deviceName,
      ipAddress: row.ipAddress,
      trustedAt: row.trustedAt,
      lastSeenAt: row.lastSeenAt,
    });
  }

  static toPersistence(device: TrustedDevice): PrismaTrustedDevice {
    return {
      id: device.id,
      userId: device.userId,
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      ipAddress: device.ipAddress,
      trustedAt: device.trustedAt,
      lastSeenAt: device.lastSeenAt,
    };
  }
}
