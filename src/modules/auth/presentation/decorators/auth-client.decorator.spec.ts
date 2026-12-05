import { describe, expect, it } from 'vitest';
import type { Request } from 'express';
import { resolveAuthClientFromRequest } from './auth-client.decorator.js';

const VALID_HEADER_ID = '550e8400-e29b-41d4-a716-446655440000';
const VALID_COOKIE_ID = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

const mockReq = (
  headers: Record<string, string | string[] | undefined>,
  ip = '203.0.113.5',
) => ({ ip, headers }) as unknown as Request;

describe('resolveAuthClientFromRequest (@AuthClient, AC-21)', () => {
  it('prefers valid X-Device-Id header over cookie', () => {
    const result = resolveAuthClientFromRequest(
      mockReq({
        'user-agent': 'Chrome/128',
        'x-device-id': VALID_HEADER_ID,
        cookie: `ecom_device_id=${VALID_COOKIE_ID}`,
      }),
    );

    expect(result).toEqual({
      ip: '203.0.113.5',
      userAgent: 'Chrome/128',
      deviceId: VALID_HEADER_ID,
    });
  });

  it('falls back to valid ecom_device_id cookie when header is absent or invalid', () => {
    const result = resolveAuthClientFromRequest(
      mockReq({
        'user-agent': 'Safari/18',
        'x-device-id': 'bad',
        cookie: `foo=bar; ecom_device_id=${encodeURIComponent(VALID_COOKIE_ID)}`,
      }),
    );

    expect(result.deviceId).toBe(VALID_COOKIE_ID);
  });

  it('collapses malformed header and cookie to undefined', () => {
    const result = resolveAuthClientFromRequest({
      headers: {
        'x-device-id': ['short', VALID_HEADER_ID],
        cookie: 'ecom_device_id=invalid spaces here',
      },
    } as unknown as Request);

    expect(result).toEqual({
      ip: '',
      userAgent: '',
      deviceId: undefined,
    });
  });
});
