import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import type { ITrustedDeviceRepository } from '../../domain/index.js';
import { AUTH_NEW_DEVICE_LOGIN, TrustedDevice } from '../../domain/index.js';
import { CustomerDeviceTrustService } from './customer-device-trust.service.js';

const NOW = new Date('2026-12-04T10:00:00Z');
const DEVICE_ID = '550e8400-e29b-41d4-a716-446655440000';

describe('CustomerDeviceTrustService (AC-15..AC-20)', () => {
  let repo: {
    recordVisit: ReturnType<typeof vi.fn>;
    enqueueAlert: ReturnType<typeof vi.fn>;
    untrustMany: ReturnType<typeof vi.fn>;
  };
  let service: CustomerDeviceTrustService;

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    repo = {
      recordVisit: vi.fn().mockResolvedValue(true),
      enqueueAlert: vi.fn().mockResolvedValue(undefined),
      untrustMany: vi.fn().mockResolvedValue(undefined),
    };
    service = new CustomerDeviceTrustService(
      repo as unknown as ITrustedDeviceRepository,
    );
  });

  it('skips non-CUSTOMER staff logins completely (AC-19)', async () => {
    await service.recordLogin({
      userId: 'admin-1',
      role: 'ADMIN',
      sessionId: 'sid-admin',
      deviceId: DEVICE_ID,
      userAgent: 'Chrome',
      deviceName: 'Chrome',
      ipAddress: '10.0.0.1',
      now: NOW,
      isNewRegistration: false,
    });

    expect(repo.recordVisit).not.toHaveBeenCalled();
    expect(repo.enqueueAlert).not.toHaveBeenCalled();
  });

  it('trusts initial customer device without emitting an alert on new registration (AC-15)', async () => {
    await service.recordLogin({
      userId: 'cust-1',
      role: 'CUSTOMER',
      sessionId: 'sid-1',
      deviceId: DEVICE_ID,
      userAgent: 'Chrome/128',
      deviceName: 'Chrome/128',
      ipAddress: '203.0.113.1',
      now: NOW,
      isNewRegistration: true,
    });

    expect(repo.recordVisit).toHaveBeenCalledOnce();
    const [device, alert] = repo.recordVisit.mock.calls[0];
    expect(device).toBeInstanceOf(TrustedDevice);
    expect(device.deviceId).toBe(DEVICE_ID);
    expect(alert).toBeUndefined();
  });

  it('attaches auth.new_device_login outbox draft when existing customer logs in with deviceId (AC-16, AC-17)', async () => {
    await service.recordLogin({
      userId: 'cust-1',
      role: 'CUSTOMER',
      sessionId: 'sid-2',
      deviceId: DEVICE_ID,
      userAgent: 'Safari',
      deviceName: 'Safari',
      ipAddress: '203.0.113.2',
      now: NOW,
      isNewRegistration: false,
    });

    const [, alert] = repo.recordVisit.mock.calls[0];
    expect(alert.type).toBe(AUTH_NEW_DEVICE_LOGIN);
    expect(alert.aggregateId).toBe('sid-2');
    expect(alert.payload).toMatchObject({
      sessionId: 'sid-2',
      userId: 'cust-1',
      deviceName: 'Safari',
      ipAddress: '203.0.113.2',
    });
  });

  it('enqueues alert directly when existing customer logs in without deviceId, but stays silent on registration (AC-17)', async () => {
    await service.recordLogin({
      userId: 'cust-1',
      role: 'CUSTOMER',
      sessionId: 'sid-reg',
      deviceId: undefined,
      userAgent: 'Postman',
      deviceName: 'Postman',
      ipAddress: '203.0.113.3',
      now: NOW,
      isNewRegistration: true,
    });
    expect(repo.enqueueAlert).not.toHaveBeenCalled();

    await service.recordLogin({
      userId: 'cust-1',
      role: 'CUSTOMER',
      sessionId: 'sid-3',
      deviceId: undefined,
      userAgent: 'Postman',
      deviceName: 'Postman',
      ipAddress: '203.0.113.3',
      now: NOW,
      isNewRegistration: false,
    });
    expect(repo.recordVisit).not.toHaveBeenCalled();
    expect(repo.enqueueAlert).toHaveBeenCalledOnce();
  });

  it('deduplicates deviceIds when untrusting and ignores empty lists (AC-20)', async () => {
    await service.untrustDevices('cust-1', ['', '']);
    expect(repo.untrustMany).not.toHaveBeenCalled();

    await service.untrustDevices('cust-1', ['dev-1', 'dev-2', 'dev-1']);
    expect(repo.untrustMany).toHaveBeenCalledWith('cust-1', ['dev-1', 'dev-2']);
  });

  it('recordLoginSafely never throws if repository fails', async () => {
    repo.recordVisit.mockRejectedValueOnce(new Error('pg timeout'));

    await expect(
      service.recordLoginSafely({
        userId: 'cust-1',
        role: 'CUSTOMER',
        sessionId: 'sid-4',
        deviceId: DEVICE_ID,
        userAgent: 'Chrome',
        deviceName: 'Chrome',
        ipAddress: '203.0.113.4',
        now: NOW,
        isNewRegistration: false,
      }),
    ).resolves.toBeUndefined();
  });
});
