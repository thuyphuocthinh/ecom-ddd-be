import { HashUtil } from '@/core/index.js';

/**
 * Turns an object into the text PayOS signs: the keys in alphabetical order, as `key1=value1&key2=value2`.
 * A key whose value is null (or the text "null" / "undefined") stays, with an empty value
 * (`key=`), exactly as the PayOS SDK writes it; only a key that is missing altogether is left out.
 * A webhook has fields such as `counterAccountBankId` that PayOS sends as null, and the signature
 * covers them as empty, so leaving them out gives another text and a signature that never matches.
 */
export function sortObjToQueryStr(obj: Record<string, unknown>): string {
  return Object.keys(obj)
    .sort()
    .filter((key) => obj[key] !== undefined)
    .map((key) => `${key}=${textOf(obj[key])}`)
    .join('&');
}

function textOf(value: unknown): string {
  if (value === null || value === 'null' || value === 'undefined') return '';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** The HMAC-SHA256 of `data` with `secretKey`, as hex. */
export function computeHmacSha256(data: string, secretKey: string): string {
  return HashUtil.hmacSha256(secretKey, data);
}

/** Compares two strings in constant time, so the time taken does not tell how much of a signature was right. */
export function verifyTimingSafe(expected: string, actual: string): boolean {
  return HashUtil.timingSafeEqual(expected, actual);
}

// PayOS gives the time of a transaction as Vietnam time ("2026-10-20 18:25:00"), without a zone
export const PAYOS_LOCAL_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

/** The time PayOS wrote (Vietnam time without a zone, or a full ISO time), or null when it is not one. */
export function parsePayosTime(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const parsed = new Date(
    PAYOS_LOCAL_TIME.test(value) ? `${value.replace(' ', 'T')}+07:00` : value,
  );
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
