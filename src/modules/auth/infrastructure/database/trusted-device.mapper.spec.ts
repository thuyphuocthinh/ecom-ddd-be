import { describe, expect, it } from 'vitest';
import type { TrustedDevice as PrismaTrustedDevice } from '@prisma/client';
import { TrustedDevice } from '../../domain/index.js';
import { TrustedDeviceMapper } from './trusted-device.mapper.js';

const row: PrismaTrustedDevice = {
  id: 'td-1',
  userId: 'user-1',
  deviceId: 'device-1234567890abcdef',
  deviceName: 'Chrome/128',
  ipAddress: '203.0.113.7',
  trustedAt: new Date('2026-12-01T10:00:00Z'),
  lastSeenAt: new Date('2026-12-04T10:00:00Z'),
};

describe('TrustedDeviceMapper', () => {
  it('maps a Prisma row to a domain TrustedDevice and back losslessly', () => {
    const domain = TrustedDeviceMapper.toDomain(row);

    expect(domain).toBeInstanceOf(TrustedDevice);
    expect(domain).toMatchObject(row);
    expect(TrustedDeviceMapper.toPersistence(domain)).toEqual(row);
  });
});
