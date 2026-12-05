import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { AccountMailer } from './account-mailer.service.js';
import { buildGoogleLinkedEmail } from './google-linked-email.js';
import { buildNewDeviceAlertEmail } from './new-device-alert-email.js';
import type { AppConfig, IEmailDispatcher } from '@/core/index.js';

describe('buildGoogleLinkedEmail', () => {
  const message = buildGoogleLinkedEmail({
    to: 'a@example.com',
    appName: 'Ecom',
  });

  it('tells the owner a Google account was linked and what to do if it was not them (AC-3)', () => {
    expect(message.to).toBe('a@example.com');
    expect(message.subject).toContain('Ecom');
    expect(message.text).toContain('Google');
    expect(message.text).toContain('Nếu không phải bạn');
    expect(message.text).toContain('đổi mật khẩu');
  });

  it('carries no code, no password and no link to click', () => {
    expect(message.text).not.toMatch(/\d{6}/);
    expect(message.text).not.toMatch(/https?:\/\//);
  });
});

describe('AccountMailer', () => {
  let dispatcher: { dispatch: ReturnType<typeof vi.fn> };
  let mailer: AccountMailer;
  let logged: string[];

  beforeEach(() => {
    logged = [];
    vi.spyOn(Logger.prototype, 'error').mockImplementation((m: any) => {
      logged.push(String(m));
    });
    dispatcher = { dispatch: vi.fn().mockResolvedValue(undefined) };
    mailer = new AccountMailer(
      dispatcher as unknown as IEmailDispatcher,
      { name: 'Ecom' } as AppConfig,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it('hands the notice to the dispatcher', async () => {
    await mailer.sendGoogleLinked('a@example.com');

    expect(dispatcher.dispatch.mock.calls[0][0].to).toBe('a@example.com');
  });

  it('swallows a failure to queue it and logs it without the address (the link already exists)', async () => {
    dispatcher.dispatch.mockRejectedValue(new ServiceUnavailableException());

    await expect(
      mailer.sendGoogleLinked('a@example.com'),
    ).resolves.toBeUndefined();

    expect(logged.join('\n')).toContain('Could not queue');
    expect(logged.join('\n')).not.toContain('a@example.com');
  });

  describe('sendNewDeviceLogin & buildNewDeviceAlertEmail (AC-17)', () => {
    it('builds CTA URL targeting /account/profile?sessionId=...#sessions when storefrontUrl is configured', () => {
      const msg = buildNewDeviceAlertEmail({
        to: 'cust@example.com',
        appName: 'Ecom',
        storefrontUrl: 'https://shop.ecom.vn/',
        sessionId: 'sess/123',
        deviceName:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
        ipAddress: '203.0.113.9',
        occurredAt: new Date('2026-12-04T08:00:00Z'),
      });

      expect(msg.to).toBe('cust@example.com');
      expect(msg.subject).toContain('Ecom');
      expect(msg.html).toContain(
        'https://shop.ecom.vn/account/profile?sessionId=sess%2F123#sessions',
      );
      expect(msg.html).toContain('Safari');
      expect(msg.html).toContain('iOS');
    });

    it('omits CTA button safely when storefrontUrl is missing', () => {
      const msg = buildNewDeviceAlertEmail({
        to: 'cust@example.com',
        appName: 'Ecom',
        sessionId: 'sess-1',
        deviceName: 'Unknown device',
        ipAddress: '',
        occurredAt: new Date('2026-12-04T08:00:00Z'),
      });

      expect(msg.html).not.toContain('undefined/account/profile');
      expect(msg.text).toContain('Thiết bị chưa xác định');
    });

    it('propagates dispatch errors on sendNewDeviceLogin so inbox consumer can retry (AC-18)', async () => {
      const mailerWithStorefront = new AccountMailer(
        dispatcher as unknown as IEmailDispatcher,
        { name: 'Ecom', storefrontUrl: 'https://shop.ecom.vn' } as AppConfig,
      );

      await mailerWithStorefront.sendNewDeviceLogin({
        email: 'cust@example.com',
        sessionId: 'sess-1',
        deviceName: 'Chrome/128',
        ipAddress: '203.0.113.1',
        occurredAt: new Date('2026-12-04T08:00:00Z'),
      });
      expect(dispatcher.dispatch.mock.calls[0][0].html).toContain(
        'https://shop.ecom.vn/account/profile?sessionId=sess-1#sessions',
      );

      dispatcher.dispatch.mockRejectedValueOnce(new Error('smtp error'));
      await expect(
        mailerWithStorefront.sendNewDeviceLogin({
          email: 'cust@example.com',
          sessionId: 'sess-1',
          deviceName: 'Chrome/128',
          ipAddress: '203.0.113.1',
          occurredAt: new Date('2026-12-04T08:00:00Z'),
        }),
      ).rejects.toThrow('smtp error');
    });
  });
});
