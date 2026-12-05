import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHash } from 'crypto';
import { AuthErrorCodes } from '@/core/domain/exceptions/error-codes.js';
import type { IOAuthProviderRegistry } from '../../domain/index.js';
import type { OAuthStateStore } from '../../infrastructure/index.js';
import { StartOAuthCommand } from './start-oauth.command.js';
import { StartOAuthHandler } from './start-oauth.handler.js';

describe('StartOAuthHandler', () => {
  let provider: {
    isConfigured: ReturnType<typeof vi.fn>;
    buildAuthorizeUrl: ReturnType<typeof vi.fn>;
  };
  let registry: { get: ReturnType<typeof vi.fn> };
  let stateStore: { saveTransaction: ReturnType<typeof vi.fn> };
  let handler: StartOAuthHandler;

  beforeEach(() => {
    provider = {
      isConfigured: vi.fn().mockReturnValue(true),
      buildAuthorizeUrl: vi
        .fn()
        .mockResolvedValue('https://accounts.google.com/auth?...'),
    };
    registry = { get: vi.fn().mockReturnValue(provider) };
    stateStore = { saveTransaction: vi.fn().mockResolvedValue(undefined) };
    handler = new StartOAuthHandler(
      registry as unknown as IOAuthProviderRegistry,
      stateStore as unknown as OAuthStateStore,
    );
  });

  it('generates txId, state, nonce, PKCE S256 verifier/challenge, saves tx, and returns authorizeUrl (AC-23)', async () => {
    const res = await handler.execute(new StartOAuthCommand('google'));

    expect(res.authorizeUrl).toBe('https://accounts.google.com/auth?...');
    expect(res.txId.length).toBeGreaterThanOrEqual(32);

    const [savedTxId, savedTx] = stateStore.saveTransaction.mock.calls[0];
    expect(savedTxId).toBe(res.txId);
    expect(savedTx.provider).toBe('google');
    expect(savedTx.state.length).toBeGreaterThanOrEqual(32);
    expect(savedTx.nonce.length).toBeGreaterThanOrEqual(32);
    expect(savedTx.codeVerifier.length).toBeGreaterThanOrEqual(32);

    const expectedChallenge = createHash('sha256')
      .update(savedTx.codeVerifier)
      .digest('base64url');
    expect(provider.buildAuthorizeUrl).toHaveBeenCalledWith({
      state: savedTx.state,
      nonce: savedTx.nonce,
      codeChallenge: expectedChallenge,
    });
  });

  it('persists normalized deviceId in OAuth transaction when provided (AC-21)', async () => {
    const deviceId = '550e8400-e29b-41d4-a716-446655440000';
    await handler.execute(new StartOAuthCommand('google', deviceId));

    const [, savedTx] = stateStore.saveTransaction.mock.calls[0];
    expect(savedTx.deviceId).toBe(deviceId);
  });

  it('throws 503 AUTH-018 when provider is not configured (AC-30)', async () => {
    provider.isConfigured.mockReturnValue(false);

    await expect(
      handler.execute(new StartOAuthCommand('google')),
    ).rejects.toMatchObject({
      code: AuthErrorCodes.GOOGLE_NOT_CONFIGURED.code,
    });
    await expect(
      handler.execute(new StartOAuthCommand('facebook')),
    ).rejects.toMatchObject({
      code: AuthErrorCodes.FACEBOOK_NOT_CONFIGURED.code,
    });
    expect(stateStore.saveTransaction).not.toHaveBeenCalled();
  });
});
