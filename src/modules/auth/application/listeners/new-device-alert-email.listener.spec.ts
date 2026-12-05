import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import type { IEventBus } from '@/core/index.js';
import {
  AUTH_NEW_DEVICE_LOGIN,
  type ITrustedDeviceRepository,
} from '../../domain/index.js';
import type { IAuthUserContactPort } from '../ports/auth-user-contact.port.js';
import type { AccountMailer } from '../services/account-mailer.service.js';
import {
  AUTH_NEW_DEVICE_EMAIL_CONSUMER,
  NewDeviceAlertEmailListener,
} from './new-device-alert-email.listener.js';

describe('NewDeviceAlertEmailListener (AC-17, AC-18, AC-19)', () => {
  let bus: { subscribe: ReturnType<typeof vi.fn> };
  let trustedDevices: {
    claimAlertInbox: ReturnType<typeof vi.fn>;
    releaseAlertInbox: ReturnType<typeof vi.fn>;
  };
  let userContacts: { getContact: ReturnType<typeof vi.fn> };
  let accountMailer: { sendNewDeviceLogin: ReturnType<typeof vi.fn> };
  let listener: NewDeviceAlertEmailListener;

  const baseEvent = {
    id: 'evt-1',
    name: AUTH_NEW_DEVICE_LOGIN,
    occurredAt: new Date('2026-12-04T10:00:00Z'),
    data: {
      sessionId: 'sid-new',
      userId: 'user-1',
      deviceName: 'Chrome/128',
      ipAddress: '203.0.113.9',
      occurredAt: '2026-12-04T10:00:00.000Z',
    },
  };

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    bus = { subscribe: vi.fn() };
    trustedDevices = {
      claimAlertInbox: vi.fn().mockResolvedValue(true),
      releaseAlertInbox: vi.fn().mockResolvedValue(undefined),
    };
    userContacts = {
      getContact: vi
        .fn()
        .mockResolvedValue({ id: 'user-1', email: 'customer@example.com' }),
    };
    accountMailer = {
      sendNewDeviceLogin: vi.fn().mockResolvedValue(undefined),
    };

    listener = new NewDeviceAlertEmailListener(
      bus as unknown as IEventBus,
      trustedDevices as unknown as ITrustedDeviceRepository,
      userContacts as unknown as IAuthUserContactPort,
      accountMailer as unknown as AccountMailer,
    );
  });

  it('subscribes to auth.new_device_login on module init', () => {
    listener.onModuleInit();

    expect(bus.subscribe).toHaveBeenCalledWith(
      { name: AUTH_NEW_DEVICE_EMAIL_CONSUMER, pattern: AUTH_NEW_DEVICE_LOGIN },
      expect.any(Function),
    );
  });

  it('claims inbox, resolves user email via port, and sends alert email', async () => {
    await listener.handle(baseEvent);

    expect(trustedDevices.claimAlertInbox).toHaveBeenCalledWith(
      AUTH_NEW_DEVICE_EMAIL_CONSUMER,
      'evt-1',
    );
    expect(userContacts.getContact).toHaveBeenCalledWith('user-1');
    expect(accountMailer.sendNewDeviceLogin).toHaveBeenCalledWith({
      email: 'customer@example.com',
      sessionId: 'sid-new',
      deviceName: 'Chrome/128',
      ipAddress: '203.0.113.9',
      occurredAt: new Date('2026-12-04T10:00:00.000Z'),
    });
  });

  it('ignores duplicate deliveries when inbox is already claimed (AC-18)', async () => {
    trustedDevices.claimAlertInbox.mockResolvedValueOnce(false);

    await listener.handle(baseEvent);

    expect(userContacts.getContact).not.toHaveBeenCalled();
    expect(accountMailer.sendNewDeviceLogin).not.toHaveBeenCalled();
  });

  it('skips incomplete payloads, missing users, and synthetic Facebook emails (AC-19)', async () => {
    await listener.handle({ ...baseEvent, data: { userId: 'user-1' } });
    expect(trustedDevices.claimAlertInbox).not.toHaveBeenCalled();

    userContacts.getContact.mockResolvedValueOnce({
      id: 'user-fb',
      email: 'fb_12345@facebook.ecom.vn',
    });
    await listener.handle(baseEvent);
    expect(accountMailer.sendNewDeviceLogin).not.toHaveBeenCalled();

    userContacts.getContact.mockResolvedValueOnce(null);
    await listener.handle(baseEvent);
    expect(accountMailer.sendNewDeviceLogin).not.toHaveBeenCalled();
  });

  it('releases inbox claim and rethrows when mailer or contact lookup fails (AC-18)', async () => {
    accountMailer.sendNewDeviceLogin.mockRejectedValueOnce(
      new Error('smtp down'),
    );

    await expect(listener.handle(baseEvent)).rejects.toThrow('smtp down');
    expect(trustedDevices.releaseAlertInbox).toHaveBeenCalledWith(
      AUTH_NEW_DEVICE_EMAIL_CONSUMER,
      'evt-1',
    );
  });
});
