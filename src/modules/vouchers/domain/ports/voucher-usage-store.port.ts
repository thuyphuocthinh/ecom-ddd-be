/** What `take` found. Only TAKEN changed anything. */
export type TakeResult =
  /** A use was taken: both counters went up by one. */
  | { kind: 'TAKEN' }
  /** This very order already took a use of this voucher (a request sent again): nothing changed. */
  | { kind: 'ALREADY_TAKEN' }
  /** This order already took a use of a DIFFERENT voucher (or for another user): nothing changed. */
  | { kind: 'OTHER_VOUCHER' }
  /** Redis has no counter for the voucher and/or for this user (it lost them): rebuild, then ask again. */
  | { kind: 'MISSING'; total: boolean; user: boolean }
  /** Every use of the voucher is taken. */
  | { kind: 'USED_UP' }
  /** This user has taken all the uses allowed per person. */
  | { kind: 'USER_LIMIT' };

/** Who took a use for an order: read back from the "took a use" record. */
export interface TakenRecord {
  voucherId: string;
  userId: string;
}

/** The counters Redis has for one voucher; null for a counter it has not got. */
export interface UsageCounters {
  used: number | null;
  usedByUser: number | null;
}

/**
 * The fast side of the voucher uses: how many uses of a voucher are taken (all users together, and
 * per user), kept in Redis. It only guards against handing out more than the limit and can always
 * be rebuilt from the orders that carry the voucher. The LIMITS are not here: they are read from
 * Postgres and handed in on every call, so changing one needs nothing from Redis.
 *
 * Every method rejects with `VOU-007` when Redis cannot be reached. The caller must treat that as
 * "do not hand out a use": a use that cannot be checked is never given.
 */
export interface IVoucherUsageStore {
  /**
   * Takes one use of a voucher for an order in ONE atomic step: if the voucher has a use left and
   * the user has not used up their share, both counters go up and the order's "took a use" record
   * is written; otherwise nothing changes.
   */
  take(params: {
    orderId: string;
    voucherId: string;
    userId: string;
    totalLimit: number;
    perUserLimit: number;
  }): Promise<TakeResult>;

  /**
   * Gives back the use `take` took for an order, but only if the order's "took a use" record still
   * exists, and removes that record, all in one step. So it gives back at most once, even when a
   * repair job and the request itself both try. Returns whether it did.
   */
  undoTake(
    orderId: string,
    voucherId: string,
    userId: string,
  ): Promise<boolean>;

  /** Who an order's "took a use" record says took the use, or null when it has no record. */
  readTaken(orderId: string): Promise<TakenRecord | null>;

  /** Stops watching an order's "took a use" record (the order is saved). The record itself expires by itself. */
  untrack(orderId: string): Promise<void>;

  /** Orders whose "took a use" record is older than `olderThanMs` (Redis clock), oldest first. */
  listStaleTaken(olderThanMs: number, limit: number): Promise<string[]>;

  /**
   * Gives back the use of an order that was closed: both counters go down by one, but only the
   * first time for this order (a marker is written in the same step), and a counter Redis has
   * not got is skipped, NOT created. Returns whether this call was the one that gave it back.
   */
  giveBack(
    orderId: string,
    voucherId: string,
    userId: string,
  ): Promise<boolean>;

  /** The counters Redis has now for each (voucher, user), without changing anything. Keyed by voucherId. */
  peek(
    entries: ReadonlyArray<{ voucherId: string; userId: string }>,
  ): Promise<Map<string, UsageCounters>>;

  /** Writes the all-users counter of a voucher only if Redis has none, so a rebuild never overwrites a live one. */
  setUsedIfAbsent(voucherId: string, used: number): Promise<boolean>;

  /** Writes the counter of one user for a voucher only if Redis has none. */
  setUsedByUserIfAbsent(
    voucherId: string,
    userId: string,
    used: number,
  ): Promise<boolean>;
}
