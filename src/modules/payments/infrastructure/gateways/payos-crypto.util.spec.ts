import { describe, expect, it } from 'vitest';
import {
  computeHmacSha256,
  sortObjToQueryStr,
  verifyTimingSafe,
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
});
