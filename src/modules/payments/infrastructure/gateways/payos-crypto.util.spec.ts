import { describe, expect, it } from 'vitest';
import {
  computeHmacSha256,
  sortObjToQueryStr,
  verifyTimingSafe,
  parsePayosTime,
} from './payos-crypto.util.js';

describe('payos-crypto.util', () => {
  describe('sortObjToQueryStr', () => {
    it('sorts keys in alphabetical order', () => {
      const obj = {
        orderCode: 123456,
        amount: 50000,
        description: 'Test payment',
        cancelUrl: 'http://localhost/cancel',
        returnUrl: 'http://localhost/return',
      };
      const queryStr = sortObjToQueryStr(obj);
      expect(queryStr).toBe(
        'amount=50000&cancelUrl=http://localhost/cancel&description=Test payment&orderCode=123456&returnUrl=http://localhost/return',
      );
    });

    it('keeps a null value as an empty one, and leaves out a missing key', () => {
      const obj = {
        b: 'second',
        a: 'first',
        c: null,
        d: undefined,
        e: 'null',
      };
      const queryStr = sortObjToQueryStr(obj);
      expect(queryStr).toBe('a=first&b=second&c=&e=');
    });

    it('handles nested objects by stringifying them', () => {
      const obj = {
        items: [{ skuId: '1', quantity: 2 }],
        name: 'Order',
      };
      const queryStr = sortObjToQueryStr(obj);
      expect(queryStr).toBe('items=[{"skuId":"1","quantity":2}]&name=Order');
    });
  });

  describe('computeHmacSha256', () => {
    const secret = 'test-checksum-key-1234567890';

    it('computes expected deterministic hash', () => {
      const data = 'amount=50000&orderCode=123456';
      const hash1 = computeHmacSha256(data, secret);
      const hash2 = computeHmacSha256(data, secret);
      expect(hash1).toBe(hash2);
      expect(hash1).toMatch(/^[a-f0-9]{64}$/);
    });

    it('returns different hash for different data or secret', () => {
      const data = 'amount=50000&orderCode=123456';
      const hash1 = computeHmacSha256(data, secret);
      const hash2 = computeHmacSha256('amount=50001&orderCode=123456', secret);
      const hash3 = computeHmacSha256(data, 'different-secret');
      expect(hash1).not.toBe(hash2);
      expect(hash1).not.toBe(hash3);
    });
  });

  describe('verifyTimingSafe', () => {
    it('returns true for identical signatures', () => {
      const sig =
        'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';
      expect(verifyTimingSafe(sig, sig)).toBe(true);
    });

    it('returns false for different length strings', () => {
      expect(verifyTimingSafe('abc', 'abcd')).toBe(false);
    });

    it('returns false for same length but different strings', () => {
      expect(verifyTimingSafe('abc', 'abd')).toBe(false);
    });

    it('returns false for non-string inputs', () => {
      // @ts-expect-error test invalid inputs
      expect(verifyTimingSafe(null, 'abc')).toBe(false);
      // @ts-expect-error test invalid inputs
      expect(verifyTimingSafe('abc', undefined)).toBe(false);
    });
  });

  describe('parsePayosTime', () => {
    it('returns null for non-string or empty inputs', () => {
      expect(parsePayosTime(null)).toBeNull();
      expect(parsePayosTime(undefined)).toBeNull();
      expect(parsePayosTime(123456789)).toBeNull();
      expect(parsePayosTime('')).toBeNull();
    });

    it('returns null for invalid date strings', () => {
      expect(parsePayosTime('not-a-date')).toBeNull();
    });

    it('parses PayOS local Vietnam time with +07:00 zone', () => {
      const date = parsePayosTime('2026-10-20 18:25:00');
      expect(date).toBeInstanceOf(Date);
      expect(date?.toISOString()).toBe('2026-10-20T11:25:00.000Z');
    });

    it('parses full ISO date string accurately', () => {
      const date = parsePayosTime('2026-10-20T12:00:00.000Z');
      expect(date).toBeInstanceOf(Date);
      expect(date?.toISOString()).toBe('2026-10-20T12:00:00.000Z');
    });
  });
});
