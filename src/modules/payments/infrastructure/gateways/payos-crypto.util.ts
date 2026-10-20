import { createHmac, timingSafeEqual } from 'node:crypto';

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
  return createHmac('sha256', secretKey).update(data, 'utf8').digest('hex');
}

/** Compares two strings in constant time, so the time taken does not tell how much of a signature was right. */
export function verifyTimingSafe(expected: string, actual: string): boolean {
  if (typeof expected !== 'string' || typeof actual !== 'string') {
    return false;
  }
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(actual, 'utf8');
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}
