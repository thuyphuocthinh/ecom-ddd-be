const GLOBAL_PREFIX = 'ecom';
const GLOBAL_VER = 'v1';

import { buildTTL } from '../../utils/ttl.util.js';

/**
 * Semantic TTL constants (in seconds).
 * Pick based on data volatility — see comment block at the bottom of this file.
 */
export const TTL = {
  TINY: buildTTL('MINUTE', 1), // highly volatile (stock count, live price)
  SHORT: buildTTL('MINUTE', 5), // semi-volatile (product / category detail)
  MEDIUM: buildTTL('HOUR', 1), // semi-static (user profile, settings)
  LONG: buildTTL('DAY', 1), // static (lookup tables, config)
  WEEK: buildTTL('DAY', 7), // almost never changes
} as const;

/**
 * Centralised cache-key factories.
 *
 * Key format:  <prefix>:<global-ver>:<domain>:<domain-ver>:<type>:<field>_<value>
 * Example:     ecom:v1:catalog:v1:product:id_01J8...
 *
 * Why a domain _VER?
 *   Bumping CATALOG._VER instantly logically invalidates every key under
 *   that domain without touching Redis — old keys just expire naturally.
 *
 * Why TRACKERS?
 *   List caches embed a version counter in their key.  Incrementing the
 *   tracker key forces a cache miss on the next list read without having
 *   to enumerate every cached page.
 */
export const CACHE = {
  CATALOG: {
    _VER: 'v1',

    SETTINGS: {
      RECENTLY_VIEWED_MAX_ITEMS: 20,
      RECENTLY_VIEWED_TTL: buildTTL('DAY', 30),
    },

    TRACKERS: {
      SEARCH: `${GLOBAL_PREFIX}:${GLOBAL_VER}:catalog:v1:tracker:search`,
      CATEGORIES: `${GLOBAL_PREFIX}:${GLOBAL_VER}:catalog:v1:tracker:categories`,
    },

    KEYS: {
      SITEMAP: `${GLOBAL_PREFIX}:${GLOBAL_VER}:catalog:v1:sitemap_data`,

      PRODUCT_DETAIL: (id: string): string =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:catalog:${CACHE.CATALOG._VER}:product:id_${id}`,

      CATEGORY_DETAIL: (id: string): string =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:catalog:${CACHE.CATALOG._VER}:category:id_${id}`,

      CATEGORY_LIST: (version: number, parentId: string | null): string =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:catalog:${CACHE.CATALOG._VER}:v${version}:category_list:parent_${parentId ?? 'root'}`,

      PRODUCT_SEARCH_PAGE: (version: number, filterHash: string): string =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:catalog:${CACHE.CATALOG._VER}:v${version}:product_search:hash_${filterHash}`,

      SKU_LOOKUP: (skuId: string): string =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:catalog:${CACHE.CATALOG._VER}:sku:id_${skuId}`,

      RECENTLY_VIEWED: (userId: string): string =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:catalog:${CACHE.CATALOG._VER}:recently_viewed:user_${userId}`,
    },
  },
  AUTH: {
    _VER: 'v1',
    SETTINGS: {
      ROTATION_GRACE_TTL: buildTTL('SECOND', 15), // grace window cho concurrent refresh
      // One-time codes sent by email (see auth-verification spec)
      OTP_LENGTH: 6,
      OTP_TTL: buildTTL('MINUTE', 10),

      // Limits per purpose. A code that leads to a password change gets tighter limits than one
      // that only confirms a new account.
      //  perClientAttempts: guesses one client (IP) gets per code before it is locked out of that code
      //  totalAttempts:     guesses from all clients together before the code is destroyed
      //  sendsPerHour:      codes that may be sent to one email address per hour
      OTP_LIMITS: {
        REGISTER_EMAIL: {
          perClientAttempts: 5,
          totalAttempts: 30,
          sendsPerHour: 5,
        },
        RESET_PASSWORD: {
          perClientAttempts: 3,
          totalAttempts: 10,
          sendsPerHour: 3,
        },
      },
      OTP_RESEND_COOLDOWN: buildTTL('MINUTE', 5),

      OTP_SENDS_WINDOW: buildTTL('HOUR', 1),
      PENDING_SIGNUP_TTL: buildTTL('MINUTE', 30), // how long a not-yet-verified registration is kept
      TOKEN_FAST_PATH_TTL: buildTTL('SECOND', 10), // In-memory fast path verification window
      OAUTH_TX_TTL: buildTTL('MINUTE', 5), // transient state/nonce/PKCE verifier lifetime
      OAUTH_EXCHANGE_TTL: buildTTL('MINUTE', 1), // one-time handoff ticket lifetime
    },
    KEYS: {
      TOKEN_FAST_PATH: (tokenHash: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:auth:${CACHE.AUTH._VER}:fast_path:${tokenHash}`,
      // Flag set when a session is revoked so its still-valid access tokens are refused at once
      SESSION_REVOKED: (sessionId: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:auth:${CACHE.AUTH._VER}:session_revoked:${sessionId}`,
      TOKEN_VERSION: (userId: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:auth:${CACHE.AUTH._VER}:version:${userId}`,
      // `subjectHash` is the sha256 of the (normalised) email, so the address itself never sits in a key
      PENDING_SIGNUP: (subjectHash: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:auth:${CACHE.AUTH._VER}:pending_signup:${subjectHash}`,
      OTP: (purpose: string, subjectHash: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:auth:${CACHE.AUTH._VER}:otp:${purpose}:${subjectHash}`,
      OTP_COOLDOWN: (purpose: string, subjectHash: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:auth:${CACHE.AUTH._VER}:otp_cooldown:${purpose}:${subjectHash}`,
      OTP_SENT: (purpose: string, subjectHash: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:auth:${CACHE.AUTH._VER}:otp_sent:${purpose}:${subjectHash}`,
      // Marks a Google ID token as used (`tokenHash` is the sha256 of the token)
      GOOGLE_TOKEN: (tokenHash: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:auth:${CACHE.AUTH._VER}:google_token:${tokenHash}`,
      // Transient OAuth/OIDC transaction (`txHash` is sha256(txId))
      OAUTH_TX: (txHash: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:auth:${CACHE.AUTH._VER}:oauth_tx:${txHash}`,
      // One-time exchange ticket (`codeHash` is sha256(exchangeCode))
      OAUTH_EXCHANGE: (codeHash: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:auth:${CACHE.AUTH._VER}:oauth_exchange:${codeHash}`,
      ROTATION_GRACE: (tokenHash: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:auth:${CACHE.AUTH._VER}:rotation_grace:${tokenHash}`,
      ROLE_PERMISSIONS: (roleCode: string): string =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:auth:${CACHE.AUTH._VER}:role_permissions:code_${roleCode}`,
    },
  },
  RATE_LIMIT: {
    _VER: 'v1',
    KEYS: {
      // route: Express route pattern (e.g. /auth/login), identifier: e.g. ip:1.1.1.1
      BUCKET: (route: string, identifier: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:ratelimit:${CACHE.RATE_LIMIT._VER}:${route}:${identifier}`,
    },
  },
  INVENTORY: {
    _VER: 'v1',
    SETTINGS: {
      // How long the "being held" record of an order survives if nobody finishes or undoes it
      // (the process died between Redis and Postgres). Far longer than any repair delay.
      INFLIGHT_RECORD_TTL: buildTTL('HOUR', 1),
    },
    KEYS: {
      // Units of a SKU that can be sold right now. Only Redis holds this number; it is rebuilt
      // from Postgres (onHand minus the units held) when the key is missing.
      AVAILABLE: (skuId: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:inventory:${CACHE.INVENTORY._VER}:available:${skuId}`,
      // "This order is being held right now": exists from the Redis deduction until Postgres has
      // the reservation. Stops a duplicate request and lets a repair job find a hold that leaked.
      INFLIGHT: (orderId: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:inventory:${CACHE.INVENTORY._VER}:inflight:${orderId}`,
      // Sorted set of the orders being held, scored by the moment (milliseconds, Redis clock)
      // they started. Lets the repair job find the old ones without scanning keys.
      INFLIGHT_INDEX: `${GLOBAL_PREFIX}:${GLOBAL_VER}:inventory:v1:inflight_index`,
    },
  },
  VOUCHER: {
    _VER: 'v1',
    SETTINGS: {
      // How long the "this order took a use" record survives if nobody undoes it (the process
      // died between Redis and Postgres). Far longer than any repair delay.
      TAKEN_RECORD_TTL: buildTTL('HOUR', 1),
      // How long the "this order's use was given back" record survives. Only has to outlast the
      // retries of a give-back that was cut short, which the sweep makes within minutes.
      RETURNED_RECORD_TTL: buildTTL('DAY', 1),
    },
    KEYS: {
      // Uses taken of a voucher, all users together. Only a copy: rebuilt from the orders that
      // carry the voucher when the key is missing. The limit is NOT in Redis, it is read from
      // Postgres every time.
      USED: (voucherId: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:voucher:${CACHE.VOUCHER._VER}:used:${voucherId}`,
      // Uses taken of a voucher by one user. Rebuilt the same way, one (voucher, user) at a time.
      USED_BY_USER: (voucherId: string, userId: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:voucher:${CACHE.VOUCHER._VER}:used:${voucherId}:user:${userId}`,
      // "This order took a use": stops a request sent again from taking a second one, and lets a
      // repair job find a use that leaked (taken, but the order was never saved).
      TAKEN: (orderId: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:voucher:${CACHE.VOUCHER._VER}:taken:${orderId}`,
      // Sorted set of the orders that took a use, scored by the moment (milliseconds, Redis clock)
      // they took it. Lets the repair job find the old ones without scanning keys.
      TAKEN_INDEX: `${GLOBAL_PREFIX}:${GLOBAL_VER}:voucher:v1:taken_index`,
      // "The use of this order was given back": makes giving back safe to repeat.
      RETURNED: (orderId: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:voucher:${CACHE.VOUCHER._VER}:returned:${orderId}`,
    },
  },
  CART: {
    _VER: 'v1',
    SETTINGS: {
      // A cart nobody changed for this long disappears; every change starts the time again
      TTL: buildTTL('DAY', 30),
    },
    KEYS: {
      // One Redis hash per user: a field per SKU, its value a small JSON with the quantity, the
      // price when it was put in and the moment it was first put in (see the cart module)
      CART: (userId: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:cart:${CACHE.CART._VER}:user:${userId}`,
    },
  },
  ORDER: {
    _VER: 'v1',
    SETTINGS: {
      PLACED_TTL: buildTTL('DAY', 7),
      USER_ORDERS_TTL: buildTTL('SECOND', 10), // Short TTL for user's order lists & status counts
    },
    TRACKERS: {
      USER_ORDERS: (userId: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:order:${CACHE.ORDER._VER}:tracker:user:${userId}`,
    },
    KEYS: {
      PLACED: (orderId: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:order:v1:placed:${orderId}`,
      USER_ORDERS_PAGE: (userId: string, version: number, filterHash: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:order:${CACHE.ORDER._VER}:user:${userId}:v${version}:page:${filterHash}`,
      USER_ORDERS_COUNTS: (
        userId: string,
        version: number,
        filterHash: string,
      ) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:order:${CACHE.ORDER._VER}:user:${userId}:v${version}:counts:${filterHash}`,
    },
  },
  USER: {
    _VER: 'v1',
    SETTINGS: {
      PROFILE_TTL: buildTTL('SECOND', 30), // Short TTL for user profile /me
    },
    KEYS: {
      PROFILE: (userId: string) =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:user:${CACHE.USER._VER}:profile:${userId}`,
    },
  },
  SHIPPING: {
    _VER: 'v1',
    SETTINGS: {
      FEE_TTL: buildTTL('MINUTE', 30),
      LOCATION_TTL: buildTTL('DAY', 7),
    },
    KEYS: {
      FEE: (
        carrier: string,
        fromDist: number,
        toDist: number,
        toWard: string,
        weight: number,
      ): string =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:shipping:${CACHE.SHIPPING._VER}:fee:${carrier}:${fromDist}_${toDist}_${toWard}_${weight}`,
      LOCATION: (carrier: string, wardCode: string): string =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:shipping:${CACHE.SHIPPING._VER}:loc:${carrier}:${wardCode}`,
    },
  },
  AI: {
    _VER: 'v1',
    SETTINGS: {
      SESSION_OWNER_TTL: buildTTL('DAY', 30),
    },
    KEYS: {
      SESSION_OWNER: (scope: string, sessionId: string): string =>
        `${GLOBAL_PREFIX}:${GLOBAL_VER}:ai:${CACHE.AI._VER}:session_owner:${scope}:${sessionId}`,
    },
  },
} as const;

/*
 * ── Cache TTL guidelines ───────────────────────────────────────────────────
 *
 * 1. Data volatility
 *    • Static (config, lookup tables)        → LONG / WEEK
 *    • Semi-static (product detail, profile)  → MEDIUM / SHORT
 *    • Highly volatile (price, stock)         → TINY / SHORT, avoid tags
 *
 * 2. List vs detail TTL
 *    • List keys   → shorter TTL (10–30 min) or version-tracked
 *    • Detail keys → longer TTL, invalidated on write
 *
 * 3. Avoid thundering-herd / cache stampede
 *    Add random jitter when setting TTL:
 *      const jitter = Math.floor(Math.random() * 60);  // 0–60 s
 *      redis.set(key, value, TTL.SHORT + jitter);
 *
 * 4. Stale data
 *    Always invalidate (redis.invalidateDetail) immediately after a
 *    successful write so the next read gets fresh data.
 * ──────────────────────────────────────────────────────────────────────────
 */
