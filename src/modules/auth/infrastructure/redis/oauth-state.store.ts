import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  CACHE,
  HashUtil,
  JobPayloadCipher,
  JsonUtil,
  RedisService,
} from '@/core/index.js';
import type { OAuthProviderKey } from '../../domain/index.js';
import { CONSUME_ONCE_SCRIPT } from './oauth.scripts.js';
import { orServiceUnavailable } from './redis-failure.js';

export const OAUTH_EXCHANGE_CIPHER = 'OAuthExchangeCipher';

export interface OAuthTransactionPayload {
  provider: OAuthProviderKey;
  state: string;
  nonce: string;
  codeVerifier: string;
  deviceId?: string;
}

export interface OAuthExchangePayload {
  accessToken: string;
  refreshToken: string;
  isNewUser: boolean;
}

/**
 * Redis-backed single-use store for transient OAuth/OIDC transactions (`oauth_tx`) and
 * one-time token handoff tickets (`oauth_exchange`, encrypted via `JobPayloadCipher`).
 * Fails closed (503) on any Redis outage.
 */
@Injectable()
export class OAuthStateStore {
  private readonly logger = new Logger(OAuthStateStore.name);

  constructor(
    private readonly redis: RedisService,
    @Inject(OAUTH_EXCHANGE_CIPHER)
    private readonly cipher: JobPayloadCipher,
  ) {}

  async saveTransaction(
    txId: string,
    payload: OAuthTransactionPayload,
  ): Promise<void> {
    await this.saveEntry(
      CACHE.AUTH.KEYS.OAUTH_TX(HashUtil.sha256(txId)),
      JSON.stringify(payload),
      CACHE.AUTH.SETTINGS.OAUTH_TX_TTL,
    );
  }

  async consumeTransaction(
    txId: string,
  ): Promise<OAuthTransactionPayload | null> {
    const raw = await this.consumeEntry(
      CACHE.AUTH.KEYS.OAUTH_TX(HashUtil.sha256(txId)),
    );
    return JsonUtil.safeParse<OAuthTransactionPayload>(raw);
  }

  async saveExchangeCode(
    code: string,
    payload: OAuthExchangePayload,
  ): Promise<void> {
    await this.saveEntry(
      CACHE.AUTH.KEYS.OAUTH_EXCHANGE(HashUtil.sha256(code)),
      this.cipher.encrypt(payload),
      CACHE.AUTH.SETTINGS.OAUTH_EXCHANGE_TTL,
    );
  }

  async consumeExchangeCode(
    code: string,
  ): Promise<OAuthExchangePayload | null> {
    const raw = await this.consumeEntry(
      CACHE.AUTH.KEYS.OAUTH_EXCHANGE(HashUtil.sha256(code)),
    );
    if (!raw) return null;
    try {
      return this.cipher.decrypt<OAuthExchangePayload>(raw);
    } catch {
      return null;
    }
  }

  private async saveEntry(
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<void> {
    await this.run((client) => client.set(key, value, 'EX', ttlSeconds));
  }

  private async consumeEntry(key: string): Promise<string | null> {
    const raw = await this.run((client) =>
      client.eval(CONSUME_ONCE_SCRIPT, 1, key),
    );
    return typeof raw === 'string' ? raw : null;
  }

  private async run<T>(
    call: (client: ReturnType<RedisService['getClient']>) => Promise<T>,
  ): Promise<T> {
    return orServiceUnavailable(this.logger, () =>
      call(this.redis.getClient()),
    );
  }
}
