export interface StockSnapshot {
  /** Units physically in the warehouse. */
  onHand: number;
  /** Units held by reservations that are still RESERVED. */
  reserved: number;
}

/** What changed when the stock on hand of a SKU was set. */
export interface StockChange {
  previousOnHand: number;
  onHand: number;
  /** The units held by RESERVED reservations at that moment. */
  reserved: number;
  /** `onHand - previousOnHand`: positive when stock was added, negative when it was taken. */
  delta: number;
}

export interface IStockRepository {
  /** What the database says about a SKU, read in one consistent step; null when it has no stock row. */
  getSnapshot(skuId: string): Promise<StockSnapshot | null>;

  /**
   * Sets the stock on hand of a SKU (creating its stock row if it has none), as an admin counted it.
   * The stock row is locked until the end, so two adjustments, or an adjustment and a payment that
   * takes units out of the warehouse, run one after the other instead of overwriting each other.
   *
   * Throws INV-010 when the SKU does not exist, and INV-011 when `onHand` is less than the units
   * held by RESERVED reservations (then nothing is written). `beforeCommit` runs after those checks
   * and before the write is committed: if it throws, nothing is written.
   */
  setOnHand(
    skuId: string,
    onHand: number,
    beforeCommit?: (change: StockChange) => Promise<void>,
  ): Promise<StockChange>;
}
