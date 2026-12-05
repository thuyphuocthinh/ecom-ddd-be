import { describe, expect, it } from 'vitest';
import {
  AUTH_NEW_DEVICE_LOGIN,
  newDeviceLoginOutboxEvent,
} from '../events/auth-outbox-events.js';
import { TrustedDevice, sanitizeDeviceName } from './trusted-device.entity.js';

const NOW = new Date('2026-12-04T10:00:00Z');
const LATER = new Date('2026-12-05T12:00:00Z');

describe('sanitizeDeviceName', () => {
  it('strips ASCII control chars and truncates long user-agent strings to 255 chars', () => {
    const dirty = `Chrome\r\n\t\x00\x7f/128 ${'x'.repeat(300)}`;
    const result = sanitizeDeviceName(dirty);

    expect(result).toHaveLength(255);
    expect(result.startsWith('Chrome/128 ')).toBe(true);
    expect(
      Array.from(result).every((char) => {
        const code = char.codePointAt(0) ?? 0;
        return code >= 0x20 && code !== 0x7f;
      }),
    ).toBe(true);
  });

  it('falls back to "Unknown device" when empty or only whitespace/control chars', () => {
    expect(sanitizeDeviceName('')).toBe('Unknown device');
    expect(sanitizeDeviceName('  \r\n\t  ')).toBe('Unknown device');
  });
});

describe('TrustedDevice entity (AC-15, AC-16)', () => {
  it('trusts a new device with sanitized UA, bounded IP, and equal trust timestamps', () => {
    const device = TrustedDevice.trust({
      id: 'td-1',
      userId: 'user-1',
      deviceId: '550e8400-e29b-41d4-a716-446655440000',
      userAgent: '  Mozilla/5.0\nChrome/128  ',
      ipAddress: '1'.repeat(100),
      now: NOW,
    });

    expect(device).toMatchObject({
      id: 'td-1',
      userId: 'user-1',
      deviceId: '550e8400-e29b-41d4-a716-446655440000',
      deviceName: 'Mozilla/5.0Chrome/128',
      ipAddress: '1'.repeat(64),
      trustedAt: NOW,
      lastSeenAt: NOW,
    });
  });

  it('updates deviceName, ipAddress, and lastSeenAt on revisit without altering trustedAt', () => {
    const device = TrustedDevice.trust({
      id: 'td-1',
      userId: 'user-1',
      deviceId: '550e8400-e29b-41d4-a716-446655440000',
      userAgent: 'Chrome/127',
      ipAddress: '203.0.113.1',
      now: NOW,
    });

    device.recordVisit({
      userAgent: 'Chrome/128',
      ipAddress: '203.0.113.2',
      now: LATER,
    });

    expect(device.trustedAt).toEqual(NOW);
    expect(device.lastSeenAt).toEqual(LATER);
    expect(device.deviceName).toBe('Chrome/128');
    expect(device.ipAddress).toBe('203.0.113.2');
  });
});

describe('newDeviceLoginOutboxEvent (AC-17)', () => {
  it('creates an auth.new_device_login draft without PII like email address', () => {
    const draft = newDeviceLoginOutboxEvent({
      sessionId: 'sid-1',
      userId: 'user-1',
      deviceName: 'Safari',
      ipAddress: '203.0.113.9',
      occurredAt: NOW,
    });

    expect(draft.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(draft.type).toBe(AUTH_NEW_DEVICE_LOGIN);
    expect(draft.aggregateId).toBe('sid-1');
    expect(draft.payload).toEqual({
      sessionId: 'sid-1',
      userId: 'user-1',
      deviceName: 'Safari',
      ipAddress: '203.0.113.9',
      occurredAt: '2026-12-04T10:00:00.000Z',
    });
    expect('email' in draft.payload).toBe(false);
  });
});
