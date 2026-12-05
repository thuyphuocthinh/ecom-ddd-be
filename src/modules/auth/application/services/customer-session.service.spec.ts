import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole, UserStatus } from '@prisma/client';
import type { CustomerDeviceTrustService } from './customer-device-trust.service.js';
import { CustomerSessionService } from './customer-session.service.js';
import type { SessionIssuer } from './session-issuer.service.js';

const NOW = new Date('2026-12-04T10:00:00Z');

describe('CustomerSessionService', () => {
  let sessionIssuer: { startWithMeta: ReturnType<typeof vi.fn> };
  let deviceTrust: { recordLoginSafely: ReturnType<typeof vi.fn> };
  let service: CustomerSessionService;

  beforeEach(() => {
    sessionIssuer = {
      startWithMeta: vi.fn().mockResolvedValue({
        accessToken: 'at-1',
        refreshToken: 'rt-1',
        session: {
          id: 'sid-1',
          deviceName: 'Chrome/128',
          ipAddress: '203.0.113.1',
          createdAt: NOW,
        },
      }),
    };
    deviceTrust = { recordLoginSafely: vi.fn().mockResolvedValue(undefined) };
    service = new CustomerSessionService(
      sessionIssuer as unknown as SessionIssuer,
      deviceTrust as unknown as CustomerDeviceTrustService,
    );
  });

  it('issues session metadata, triggers device trust check, and returns token pair', async () => {
    const user = {
      id: 'u-1',
      role: UserRole.CUSTOMER,
      status: UserStatus.ACTIVE,
    };
    const client = {
      ip: '203.0.113.1',
      userAgent: 'Mozilla/5.0 Chrome/128',
      deviceId: '550e8400-e29b-41d4-a716-446655440000',
    };

    const result = await service.issue({
      user,
      client,
      isNewRegistration: false,
    });

    expect(result).toEqual({ accessToken: 'at-1', refreshToken: 'rt-1' });
    expect(sessionIssuer.startWithMeta).toHaveBeenCalledWith(user, client);
    expect(deviceTrust.recordLoginSafely).toHaveBeenCalledWith({
      userId: 'u-1',
      role: UserRole.CUSTOMER,
      sessionId: 'sid-1',
      deviceId: client.deviceId,
      userAgent: client.userAgent,
      deviceName: 'Chrome/128',
      ipAddress: '203.0.113.1',
      now: NOW,
      isNewRegistration: false,
    });
  });
});
