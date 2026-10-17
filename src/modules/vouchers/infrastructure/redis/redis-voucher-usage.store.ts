import { Injectable, Logger } from '@nestjs/common';
import { CACHE, RedisService, VoucherErrorCodes } from '@/core/index.js';
import {
  VoucherDomainException,
  type IVoucherUsageStore,
  type TakeResult,
  type TakenRecord,
  type UsageCounters,
} from '../../domain/index.js';
import {
  GIVE_BACK_SCRIPT,
  TAKE_SCRIPT,
  UNDO_TAKE_SCRIPT,
} from './voucher.scripts.js';

const KEYS = CACHE.VOUCHER.KEYS;
const SETTINGS = CACHE.VOUCHER.SETTINGS;

// Codes the TAKE script answers with (see voucher.scripts.ts)
const TAKEN = 0;
const MISSING = 1;
const USED_UP = 2;
const USER_LIMIT = 3;
const ALREADY_TAKEN = 4;
const OTHER_VOUCHER = 5;

// The "took a use" record holds who took it; ids never contain this character
const SEPARATOR = '|';

/**
 * The voucher counters in Redis, through the Lua scripts. Fails closed: any Redis error becomes
 * `VOU-007`, so a caller can never hand out a use it could not check.
 */
@Injectable()
export class RedisVoucherUsageStore implements IVoucherUsageStore {
  private readonly logger = new Logger(RedisVoucherUsageStore.name);

  constructor(private readonly redis: RedisService) {}

  async take(params: {
    orderId: string;
    voucherId: string;
    userId: string;
    totalLimit: number;
    perUserLimit: number;
  }): Promise<TakeResult> {
    const { orderId, voucherId, userId, totalLimit, perUserLimit } = params;
    const reply = (await this.run((client) =>
      client.eval(
        TAKE_SCRIPT,
        4,
        KEYS.TAKEN(orderId),
        KEYS.TAKEN_INDEX,
        KEYS.USED(voucherId),
        KEYS.USED_BY_USER(voucherId, userId),
        orderId,
        `${voucherId}${SEPARATOR}${userId}`,
        SETTINGS.TAKEN_RECORD_TTL,
        totalLimit,
        perUserLimit,
      ),
    )) as number[];

    const [code, ...rest] = reply.map(Number);
    switch (code) {
      case TAKEN:
        return { kind: 'TAKEN' };
      case ALREADY_TAKEN:
        return { kind: 'ALREADY_TAKEN' };
      case OTHER_VOUCHER:
        return { kind: 'OTHER_VOUCHER' };
      case USED_UP:
        return { kind: 'USED_UP' };
      case USER_LIMIT:
        return { kind: 'USER_LIMIT' };
      case MISSING:
        // rest = which counters are missing: 1 = all users, 2 = this user
        return {
          kind: 'MISSING',
          total: rest.includes(1),
          user: rest.includes(2),
        };
      default:
        this.logger.error(`Unexpected answer from the take script: ${code}`);
        throw this.unavailable();
    }
  }

  async undoTake(
    orderId: string,
    voucherId: string,
    userId: string,
  ): Promise<boolean> {
    const done = await this.run((client) =>
      client.eval(
        UNDO_TAKE_SCRIPT,
        4,
        KEYS.TAKEN(orderId),
        KEYS.TAKEN_INDEX,
        KEYS.USED(voucherId),
        KEYS.USED_BY_USER(voucherId, userId),
        orderId,
      ),
    );
    return Number(done) === 1;
  }

  async readTaken(orderId: string): Promise<TakenRecord | null> {
    const raw = await this.run((client) => client.get(KEYS.TAKEN(orderId)));
    if (raw === null) return null;
    const at = raw.indexOf(SEPARATOR);
    if (at <= 0 || at === raw.length - 1) {
      this.logger.error(
        `The "took a use" record of order ${orderId} is unreadable`,
      );
      return null;
    }
    return { voucherId: raw.slice(0, at), userId: raw.slice(at + 1) };
  }

  async untrack(orderId: string): Promise<void> {
    await this.run((client) => client.zrem(KEYS.TAKEN_INDEX, orderId));
  }

  async listStaleTaken(olderThanMs: number, limit: number): Promise<string[]> {
    return this.run(async (client) => {
      // The scores are Redis-clock milliseconds, so the cut-off must come from the same clock
      const [seconds, microseconds] = await client.time();
      const now =
        Number(seconds) * 1000 + Math.floor(Number(microseconds) / 1000);
      return client.zrangebyscore(
        KEYS.TAKEN_INDEX,
        '-inf',
        now - olderThanMs,
        'LIMIT',
        0,
        limit,
      );
    });
  }

  async giveBack(
    orderId: string,
    voucherId: string,
    userId: string,
  ): Promise<boolean> {
    const done = await this.run((client) =>
      client.eval(
        GIVE_BACK_SCRIPT,
        3,
        KEYS.RETURNED(orderId),
        KEYS.USED(voucherId),
        KEYS.USED_BY_USER(voucherId, userId),
        SETTINGS.RETURNED_RECORD_TTL,
      ),
    );
    return Number(done) === 1;
  }

  async peek(
    entries: ReadonlyArray<{ voucherId: string; userId: string }>,
  ): Promise<Map<string, UsageCounters>> {
    const counters = new Map<string, UsageCounters>();
    if (entries.length === 0) return counters;
    // One round trip for the whole list: the two counters of every entry
    const values = await this.run((client) =>
      client.mget(
        ...entries.flatMap(({ voucherId, userId }) => [
          KEYS.USED(voucherId),
          KEYS.USED_BY_USER(voucherId, userId),
        ]),
      ),
    );
    const asNumber = (value: string | null): number | null =>
      value === null ? null : Number(value);
    entries.forEach(({ voucherId }, index) => {
      counters.set(voucherId, {
        used: asNumber(values[index * 2]),
        usedByUser: asNumber(values[index * 2 + 1]),
      });
    });
    return counters;
  }

  async setUsedIfAbsent(voucherId: string, used: number): Promise<boolean> {
    const written = await this.run((client) =>
      client.set(KEYS.USED(voucherId), String(used), 'NX'),
    );
    return written === 'OK';
  }

  async setUsedByUserIfAbsent(
    voucherId: string,
    userId: string,
    used: number,
  ): Promise<boolean> {
    const written = await this.run((client) =>
      client.set(KEYS.USED_BY_USER(voucherId, userId), String(used), 'NX'),
    );
    return written === 'OK';
  }

  /** Runs one Redis call; any failure becomes VOU-007 (and is logged without the data). */
  private async run<T>(
    call: (client: ReturnType<RedisService['getClient']>) => Promise<T>,
  ): Promise<T> {
    try {
      return await call(this.redis.getClient());
    } catch (error) {
      if (error instanceof VoucherDomainException) throw error;
      this.logger.error(`Redis call failed: ${(error as Error).message}`);
      throw this.unavailable();
    }
  }

  private unavailable(): VoucherDomainException {
    return new VoucherDomainException(VoucherErrorCodes.UNAVAILABLE);
  }
}
