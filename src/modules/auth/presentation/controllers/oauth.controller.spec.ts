import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { CommandBus } from '@nestjs/cqrs';
import type { Request, Response } from 'express';
import { CACHE } from '@/core/index.js';
import {
  CompleteOAuthCallbackCommand,
  ExchangeOAuthCodeCommand,
  StartOAuthCommand,
} from '../../application/index.js';
import { OAuthController } from './oauth.controller.js';

const CLIENT = { ip: '203.0.113.5', userAgent: 'Chrome' };

describe('OAuthController', () => {
  let commandBus: { execute: ReturnType<typeof vi.fn> };
  let controller: OAuthController;
  let res: {
    setHeader: ReturnType<typeof vi.fn>;
    cookie: ReturnType<typeof vi.fn>;
    clearCookie: ReturnType<typeof vi.fn>;
    redirect: ReturnType<typeof vi.fn>;
  };
  const originalEnv = process.env.NODE_ENV;

  beforeEach(() => {
    commandBus = { execute: vi.fn() };
    controller = new OAuthController(commandBus as unknown as CommandBus);
    res = {
      setHeader: vi.fn(),
      cookie: vi.fn(),
      clearCookie: vi.fn(),
      redirect: vi.fn(),
    };
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  it('start sets COOP header, HttpOnly SameSite=Lax cookie, and redirects 302 to provider (AC-23)', async () => {
    process.env.NODE_ENV = 'test';
    commandBus.execute.mockResolvedValueOnce({
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=s1',
      txId: 'tx-123',
    });
    const req = { secure: false, headers: {} } as unknown as Request;

    await controller.start(
      { provider: 'google' },
      '550e8400-e29b-41d4-a716-446655440000',
      req,
      res as unknown as Response,
    );

    expect(commandBus.execute).toHaveBeenCalledWith(
      new StartOAuthCommand('google', '550e8400-e29b-41d4-a716-446655440000'),
    );
    expect(res.setHeader).toHaveBeenCalledWith(
      'Cross-Origin-Opener-Policy',
      'unsafe-none',
    );
    expect(res.cookie).toHaveBeenCalledWith('oauth_tx', 'tx-123', {
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/api/v1/auth/oauth',
      maxAge: CACHE.AUTH.SETTINGS.OAUTH_TX_TTL * 1000,
    });
    expect(res.redirect).toHaveBeenCalledWith(
      302,
      'https://accounts.google.com/o/oauth2/v2/auth?state=s1',
    );
  });

  it('sets secure cookie when behind HTTPS proxy or production', async () => {
    commandBus.execute.mockResolvedValueOnce({
      authorizeUrl: 'https://www.facebook.com/v21.0/dialog/oauth',
      txId: 'tx-fb',
    });
    const req = {
      secure: false,
      headers: { 'x-forwarded-proto': 'https' },
    } as unknown as Request;

    await controller.start(
      { provider: 'facebook' },
      'invalid-short',
      req,
      res as unknown as Response,
    );

    expect(commandBus.execute).toHaveBeenCalledWith(
      new StartOAuthCommand('facebook', undefined),
    );
    expect(res.cookie.mock.calls[0][2].secure).toBe(true);
  });

  it('falls back to ecom_device_id cookie in start when query deviceId is absent (AC-21)', async () => {
    commandBus.execute.mockResolvedValueOnce({
      authorizeUrl: 'https://accounts.google.com/auth',
      txId: 'tx-cookie',
    });
    const cookieDeviceId = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
    const req = {
      secure: false,
      headers: { cookie: `ecom_device_id=${cookieDeviceId}` },
    } as unknown as Request;

    await controller.start(
      { provider: 'google' },
      undefined,
      req,
      res as unknown as Response,
    );

    expect(commandBus.execute).toHaveBeenCalledWith(
      new StartOAuthCommand('google', cookieDeviceId),
    );
  });

  it('callback extracts cookie, passes bounded query fields, clears cookie, and redirects 302 (AC-24, AC-25)', async () => {
    process.env.NODE_ENV = 'test';
    commandBus.execute.mockResolvedValueOnce({
      redirectUrl: 'http://localhost:3000/auth/callback?code=ex-1',
    });
    const req = {
      secure: false,
      headers: { cookie: 'foo=bar; oauth_tx=tx-cookie-1' },
    } as unknown as Request;

    await controller.callback(
      { provider: 'google' },
      '  auth-code  ',
      'state-1',
      undefined,
      CLIENT,
      req,
      res as unknown as Response,
    );

    expect(commandBus.execute).toHaveBeenCalledWith(
      new CompleteOAuthCallbackCommand(
        'google',
        'auth-code',
        'state-1',
        undefined,
        'tx-cookie-1',
        CLIENT,
      ),
    );
    expect(res.setHeader).toHaveBeenCalledWith(
      'Cross-Origin-Opener-Policy',
      'unsafe-none',
    );
    expect(res.clearCookie).toHaveBeenCalledWith('oauth_tx', {
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/api/v1/auth/oauth',
    });
    expect(res.redirect).toHaveBeenCalledWith(
      302,
      'http://localhost:3000/auth/callback?code=ex-1',
    );
  });

  it('drops oversized query values safely in callback', async () => {
    commandBus.execute.mockResolvedValueOnce({
      redirectUrl:
        'http://localhost:3000/auth/callback?error=oauth_invalid_state',
    });
    const req = { secure: false, headers: {} } as unknown as Request;

    await controller.callback(
      { provider: 'google' },
      'x'.repeat(3000),
      '   ',
      undefined,
      CLIENT,
      req,
      res as unknown as Response,
    );

    expect(commandBus.execute).toHaveBeenCalledWith(
      new CompleteOAuthCallbackCommand(
        'google',
        undefined,
        undefined,
        undefined,
        undefined,
        CLIENT,
      ),
    );
  });

  it('exchange dispatches ExchangeOAuthCodeCommand (AC-26)', async () => {
    const tokens = { accessToken: 'at', refreshToken: 'rt', isNewUser: true };
    commandBus.execute.mockResolvedValueOnce(tokens);

    await expect(controller.exchange({ code: 'ex-1' })).resolves.toEqual(
      tokens,
    );
    expect(commandBus.execute).toHaveBeenCalledWith(
      new ExchangeOAuthCodeCommand('ex-1'),
    );
  });
});
