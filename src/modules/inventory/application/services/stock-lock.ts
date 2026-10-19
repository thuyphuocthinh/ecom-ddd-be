/**
 * The name of the lock that guards the stock number of one SKU in Redis. Rebuilding a lost number
 * and changing the stock on hand both take it, so a rebuild can never read Postgres just before an
 * adjustment and write the old number just after it. Nothing on the normal buying path takes it.
 */
export const stockLockName = (skuId: string): string =>
  `inventory:rebuild:${skuId}`;
