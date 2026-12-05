import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Reflector } from '@nestjs/core';
import { TurnstileGuard, TURNSTILE_TOKEN_HEADER } from './turnstile.guard.js';
import type { ITurnstileVerifier } from '../../infrastructure/security/turnstile/turnstile-verifier.port.js';
import { AuthErrorCodes } from '../../domain/exceptions/error-codes.js';

const makeContext = (
  headers: Record<string, string | undefined> = {},
  ip = '1.2.3.4',
) =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({
        headers,
        ip,
        socket: { remoteAddress: '9.9.9.9' },
      }),
    }),
    getHandler: () => () => {},
    getClass: () => class {},
  }) as unknown as ExecutionContext;

describe('TurnstileGuard', () => {
  let reflector: { getAllAndOverride: ReturnType<typeof vi.fn> };
  let configService: { get: ReturnType<typeof vi.fn> };
  let verifier: { verify: ReturnType<typeof vi.fn> };
  let guard: TurnstileGuard;

  beforeEach(() => {
    reflector = { getAllAndOverride: vi.fn() };
    configService = {
      get: vi.fn((key: string) =>
        key === 'TURNSTILE_ENABLED' ? 'true' : undefined,
      ),
    };
    verifier = { verify: vi.fn().mockResolvedValue({ allowed: true }) };
    guard = new TurnstileGuard(
      reflector as unknown as Reflector,
      configService as unknown as ConfigService,
      verifier as unknown as ITurnstileVerifier,
    );
  });

  it('passes through when route has no @RequireTurnstile decorator', async () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);

    await expect(guard.canActivate(makeContext())).resolves.toBe(true);
    expect(verifier.verify).not.toHaveBeenCalled();
  });

  it('bypasses verification when TURNSTILE_ENABLED is not true', async () => {
    reflector.getAllAndOverride.mockReturnValue({ action: 'login' });
    configService.get.mockReturnValue('false');

    await expect(guard.canActivate(makeContext())).resolves.toBe(true);
    expect(verifier.verify).not.toHaveBeenCalled();
  });

  it('throws AUTH-029 when X-Turnstile-Token header is missing or blank', async () => {
    reflector.getAllAndOverride.mockReturnValue({ action: 'login' });

    await expect(guard.canActivate(makeContext({}))).rejects.toMatchObject({
      code: AuthErrorCodes.CAPTCHA_REQUIRED.code,
    });
    await expect(
      guard.canActivate(makeContext({ [TURNSTILE_TOKEN_HEADER]: '   ' })),
    ).rejects.toMatchObject({
      code: AuthErrorCodes.CAPTCHA_REQUIRED.code,
    });
    expect(verifier.verify).not.toHaveBeenCalled();
  });

  it('throws AUTH-030 when token exceeds max length or fails verification', async () => {
    reflector.getAllAndOverride.mockReturnValue({ action: 'login' });

    await expect(
      guard.canActivate(
        makeContext({ [TURNSTILE_TOKEN_HEADER]: 'x'.repeat(2049) }),
      ),
    ).rejects.toMatchObject({
      code: AuthErrorCodes.CAPTCHA_FAILED.code,
    });

    verifier.verify.mockResolvedValueOnce({ allowed: false });
    await expect(
      guard.canActivate(makeContext({ [TURNSTILE_TOKEN_HEADER]: 'bad-token' })),
    ).rejects.toMatchObject({
      code: AuthErrorCodes.CAPTCHA_FAILED.code,
    });
  });

  it('prefers cf-connecting-ip and passes expectedAction to verifier', async () => {
    reflector.getAllAndOverride.mockReturnValue({ action: 'register' });

    const ok = await guard.canActivate(
      makeContext({
        [TURNSTILE_TOKEN_HEADER]: '  valid-tok  ',
        'cf-connecting-ip': '198.51.100.22',
      }),
    );

    expect(ok).toBe(true);
    expect(verifier.verify).toHaveBeenCalledWith({
      token: 'valid-tok',
      remoteIp: '198.51.100.22',
      expectedAction: 'register',
    });
  });
});
