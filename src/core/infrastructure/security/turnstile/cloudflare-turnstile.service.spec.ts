import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { CloudflareTurnstileService } from './cloudflare-turnstile.service.js';
import { DomainException } from '../../../domain/exceptions/domain.exception.js';
import { AuthErrorCodes } from '../../../domain/exceptions/error-codes.js';
import * as thirdPartyHttp from '../../http/third-party-http.util.js';

function makeConfig(values: Record<string, string | undefined>): ConfigService {
  return {
    get: vi.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

describe('CloudflareTurnstileService', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('allows valid tokens matching expected action and hostname', async () => {
    const spy = vi
      .spyOn(thirdPartyHttp, 'sendThirdPartyRequest')
      .mockResolvedValue({
        success: true,
        hostname: 'ecom.vn',
        action: 'login',
      });
    const service = new CloudflareTurnstileService(
      makeConfig({
        TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
        TURNSTILE_ALLOWED_HOSTNAMES: 'ecom.vn,admin.ecom.vn',
      }),
    );

    const result = await service.verify({
      token: 'cf-token-123',
      remoteIp: '203.0.113.10',
      expectedAction: 'login',
    });

    expect(result).toEqual({ allowed: true });
    expect(spy).toHaveBeenCalledOnce();
  });

  it('rejects when Cloudflare returns success=false', async () => {
    vi.spyOn(thirdPartyHttp, 'sendThirdPartyRequest').mockResolvedValue({
      success: false,
      'error-codes': ['invalid-input-response'],
    });
    const service = new CloudflareTurnstileService(
      makeConfig({
        TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
      }),
    );

    const result = await service.verify({ token: 'bad-token' });

    expect(result).toEqual({
      allowed: false,
      reason: 'verification_failed',
      errorCodes: ['invalid-input-response'],
    });
  });

  it('rejects when hostname is not in TURNSTILE_ALLOWED_HOSTNAMES', async () => {
    vi.spyOn(thirdPartyHttp, 'sendThirdPartyRequest').mockResolvedValue({
      success: true,
      hostname: 'evil.example',
      action: 'login',
    });
    const service = new CloudflareTurnstileService(
      makeConfig({
        TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
        TURNSTILE_ALLOWED_HOSTNAMES: 'ecom.vn',
      }),
    );

    const result = await service.verify({
      token: 'valid-other-host',
      expectedAction: 'login',
    });

    expect(result).toEqual({ allowed: false, reason: 'hostname_mismatch' });
  });

  it('rejects when action mismatches expectedAction', async () => {
    vi.spyOn(thirdPartyHttp, 'sendThirdPartyRequest').mockResolvedValue({
      success: true,
      action: 'forgot_password',
    });
    const service = new CloudflareTurnstileService(
      makeConfig({
        TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
      }),
    );

    const result = await service.verify({
      token: 'replayed-token',
      expectedAction: 'login',
    });

    expect(result).toEqual({ allowed: false, reason: 'action_mismatch' });
  });

  it('fails open when TURNSTILE_FAIL_OPEN is not false and upstream errors', async () => {
    vi.spyOn(thirdPartyHttp, 'sendThirdPartyRequest').mockRejectedValue(
      new thirdPartyHttp.ThirdPartyHttpError(
        'CloudflareTurnstile',
        'TIMEOUT',
        'Timed out',
      ),
    );
    const service = new CloudflareTurnstileService(
      makeConfig({
        TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
        TURNSTILE_FAIL_OPEN: 'true',
      }),
    );

    const result = await service.verify({ token: 'any-token' });

    expect(result).toEqual({
      allowed: true,
      bypassed: true,
      reason: 'upstream_fail_open',
    });
  });

  it('throws AUTH-031 when TURNSTILE_FAIL_OPEN=false and upstream errors', async () => {
    vi.spyOn(thirdPartyHttp, 'sendThirdPartyRequest').mockRejectedValue(
      new thirdPartyHttp.ThirdPartyHttpError(
        'CloudflareTurnstile',
        'SERVER_ERROR',
        'HTTP 502',
        502,
      ),
    );
    const service = new CloudflareTurnstileService(
      makeConfig({
        TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
        TURNSTILE_FAIL_OPEN: 'false',
      }),
    );

    await expect(service.verify({ token: 'any-token' })).rejects.toMatchObject({
      code: AuthErrorCodes.CAPTCHA_UNAVAILABLE.code,
    });
  });

  it('throws AUTH-031 when TURNSTILE_SECRET_KEY is missing', async () => {
    const service = new CloudflareTurnstileService(makeConfig({}));

    await expect(service.verify({ token: 'any-token' })).rejects.toBeInstanceOf(
      DomainException,
    );
  });
});
