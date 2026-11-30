import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ServiceUnavailableException } from '@nestjs/common';
import { AuthErrorCodes } from '@/core/domain/exceptions/error-codes.js';
import type { OAuthStateStore } from '../../infrastructure/index.js';
import { ExchangeOAuthCodeCommand } from './exchange-oauth-code.command.js';
import { ExchangeOAuthCodeHandler } from './exchange-oauth-code.handler.js';

describe('ExchangeOAuthCodeHandler', () => {
  let stateStore: { consumeExchangeCode: ReturnType<typeof vi.fn> };
  let handler: ExchangeOAuthCodeHandler;

  beforeEach(() => {
    stateStore = {
      consumeExchangeCode: vi.fn().mockResolvedValue({
        accessToken: 'at-1',
        refreshToken: 'rt-1',
        isNewUser: false,
      }),
    };
    handler = new ExchangeOAuthCodeHandler(
      stateStore as unknown as OAuthStateStore,
    );
  });

  it('returns internal session tokens once for a valid exchange code (AC-26)', async () => {
    const res = await handler.execute(new ExchangeOAuthCodeCommand('ex-1'));

    expect(stateStore.consumeExchangeCode).toHaveBeenCalledWith('ex-1');
    expect(res).toEqual({
      accessToken: 'at-1',
      refreshToken: 'rt-1',
      isNewUser: false,
    });
  });

  it('throws 401 AUTH-014 when code is missing, expired, or already used (AC-26)', async () => {
    stateStore.consumeExchangeCode.mockResolvedValueOnce(null);

    await expect(
      handler.execute(new ExchangeOAuthCodeCommand('replayed')),
    ).rejects.toMatchObject({ code: AuthErrorCodes.INVALID_GOOGLE_TOKEN.code });
  });

  it('propagates 503 when Redis is unavailable (AC-31)', async () => {
    stateStore.consumeExchangeCode.mockRejectedValueOnce(
      new ServiceUnavailableException(),
    );

    await expect(
      handler.execute(new ExchangeOAuthCodeCommand('ex-1')),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
