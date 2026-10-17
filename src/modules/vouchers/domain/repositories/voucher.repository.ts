import type { Voucher } from '../entities/voucher.entity.js';

/**
 * Reads the vouchers and counts their uses. Nothing is written here: vouchers are created and
 * edited with SQL, and a use is written by the order module together with the order.
 *
 * The uses are counted from the `Order` table (read only): a use is an order that carries the
 * voucher and is not CANCELLED or EXPIRED, or is closed but has not given its use back yet.
 */
export interface IVoucherRepository {
  /** The time by the DATABASE clock, the one every voucher date is compared with. */
  databaseNow(): Promise<Date>;

  /** The voucher with this (already normalised) code, or null. */
  findByCode(code: string): Promise<Voucher | null>;

  /** Switched-on vouchers running at `now`, the ones ending soonest first. */
  listRunning(now: Date, limit: number): Promise<Voucher[]>;

  /** Uses taken of a voucher, all users together. */
  countUses(voucherId: string): Promise<number>;

  /** Uses taken of a voucher by one user. */
  countUsesByUser(voucherId: string, userId: string): Promise<number>;

  /** Which of these order ids have an order in the database. */
  findExistingOrderIds(orderIds: ReadonlyArray<string>): Promise<Set<string>>;
}
