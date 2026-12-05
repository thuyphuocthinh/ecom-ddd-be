import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ServiceUnavailableException } from '@nestjs/common';
import {
  CACHE,
  HashUtil,
  JobPayloadCipher,
  type RedisService,
} from '@/core/index.js';
import { CONSUME_ONCE_SCRIPT } from './oauth.scripts.js';
import { OAuthStateStore } from './oauth-state.store.js';

describe('OAuthStateStore', () => {
  let set: ReturnType<typeof vi.fn>;
  let evalFn: ReturnType<typeof vi.fn>;
  let store: OAuthStateStore;
  const cipher = new JobPayloadCipher(
    'test-secret-of-at-least-32-characters',
    'oauth-exchange-v1',
  );

  beforeEach(() => {
    set = vi.fn().mockResolvedValue('OK');
    evalFn = vi.fn().mockResolvedValue(null);
    store = new OAuthStateStore(
      { getClient: () => ({ set, eval: evalFn }) } as unknown as RedisService,
      cipher,
    );
  });

  describe('oauth_tx', () => {
    const txPayload = {
      provider: 'google' as const,
      state: 'state-123',
      nonce: 'nonce-456',
      codeVerifier: 'verifier-789',
      deviceId: '550e8400-e29b-41d4-a716-446655440000',
    };

    it('stores transaction under sha256(txId) key with OAUTH_TX_TTL', async () => {
      await store.saveTransaction('raw-tx-id', txPayload);

      expect(set).toHaveBeenCalledWith(
        CACHE.AUTH.KEYS.OAUTH_TX(HashUtil.sha256('raw-tx-id')),
        JSON.stringify(txPayload),
        'EX',
        CACHE.AUTH.SETTINGS.OAUTH_TX_TTL,
      );
      expect(JSON.stringify(set.mock.calls[0][0])).not.toContain('raw-tx-id');
    });

    it('consumes transaction atomically via Lua script once and returns parsed payload', async () => {
      evalFn
        .mockResolvedValueOnce(JSON.stringify(txPayload))
        .mockResolvedValueOnce(false);

      await expect(store.consumeTransaction('raw-tx-id')).resolves.toEqual(
        txPayload,
      );
      await expect(store.consumeTransaction('raw-tx-id')).resolves.toBeNull();

      expect(evalFn).toHaveBeenCalledWith(
        CONSUME_ONCE_SCRIPT,
        1,
        CACHE.AUTH.KEYS.OAUTH_TX(HashUtil.sha256('raw-tx-id')),
      );
    });

    it('returns null when stored transaction JSON is corrupted', async () => {
      evalFn.mockResolvedValueOnce('{broken-json');

      await expect(store.consumeTransaction('raw-tx-id')).resolves.toBeNull();
    });
  });

  describe('oauth_exchange', () => {
    const exchangePayload = {
      accessToken: 'live-access-jwt',
      refreshToken: 'live-refresh-jwt',
      isNewUser: true,
    };

    it('encrypts live tokens with JobPayloadCipher under sha256(code) key', async () => {
      await store.saveExchangeCode('ex-code-1', exchangePayload);

      const [key, storedValue, mode, ttl] = set.mock.calls[0];
      expect(key).toBe(
        CACHE.AUTH.KEYS.OAUTH_EXCHANGE(HashUtil.sha256('ex-code-1')),
      );
      expect(key).not.toContain('ex-code-1');
      expect(storedValue).not.toContain('live-access-jwt');
      expect(storedValue).not.toContain('live-refresh-jwt');
      expect([mode, ttl]).toEqual([
        'EX',
        CACHE.AUTH.SETTINGS.OAUTH_EXCHANGE_TTL,
      ]);

      evalFn.mockResolvedValueOnce(storedValue);
      await expect(store.consumeExchangeCode('ex-code-1')).resolves.toEqual(
        exchangePayload,
      );
    });

    it('returns null on missing or tampered exchange payload', async () => {
      evalFn.mockResolvedValueOnce(false);
      await expect(store.consumeExchangeCode('missing')).resolves.toBeNull();

      evalFn.mockResolvedValueOnce('tampered.ciphertext.value');
      await expect(store.consumeExchangeCode('tampered')).resolves.toBeNull();
    });
  });

  it('fails closed with 503 when Redis is unavailable', async () => {
    set.mockRejectedValue(new Error('ECONNREFUSED'));
    evalFn.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(
      store.saveTransaction('tx', {
        provider: 'google',
        state: 's',
        nonce: 'n',
        codeVerifier: 'v',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(store.consumeTransaction('tx')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(
      store.saveExchangeCode('code', {
        accessToken: 'a',
        refreshToken: 'r',
        isNewUser: false,
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(store.consumeExchangeCode('code')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
