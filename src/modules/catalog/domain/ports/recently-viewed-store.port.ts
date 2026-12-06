export const RECENTLY_VIEWED_STORE = Symbol('RECENTLY_VIEWED_STORE');

/**
 * Per-user ordered history of viewed product IDs (newest first), stored with a sliding TTL
 * and capped at `CACHE.CATALOG.SETTINGS.RECENTLY_VIEWED_MAX_ITEMS`. Implementations degrade
 * gracefully on store unavailability instead of breaking storefront browsing.
 */
export interface IRecentlyViewedStore {
  record(userId: string, productId: string): Promise<void>;
  sync(userId: string, productIds: readonly string[]): Promise<void>;
  listIds(userId: string, limit: number): Promise<string[]>;
  clear(userId: string): Promise<void>;
}
