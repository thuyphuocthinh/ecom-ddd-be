import { describe, it, expect } from 'vitest';
import {
  computeIdempotencyFingerprint,
  buildIdempotencyKey,
  isValidIdempotencyKey,
} from './idempotency-key.util.js';

describe('idempotency-key.util', () => {
  describe('isValidIdempotencyKey', () => {
    it('chấp nhận key hợp lệ 8 - 128 ký tự', () => {
      expect(isValidIdempotencyKey('order-attempt-001')).toBe(true);
      expect(isValidIdempotencyKey('a'.repeat(8))).toBe(true);
      expect(isValidIdempotencyKey('a'.repeat(128))).toBe(true);
    });

    it('từ chối key sai định dạng hoặc ký tự nguy hiểm', () => {
      expect(isValidIdempotencyKey('short')).toBe(false);
      expect(isValidIdempotencyKey('a'.repeat(129))).toBe(false);
      expect(isValidIdempotencyKey('key with space')).toBe(false);
      expect(isValidIdempotencyKey('key;injection')).toBe(false);
      expect(isValidIdempotencyKey('')).toBe(false);
      expect(isValidIdempotencyKey(null)).toBe(false);
      expect(isValidIdempotencyKey(undefined)).toBe(false);
      expect(isValidIdempotencyKey(12345678)).toBe(false);
    });
  });

  describe('computeIdempotencyFingerprint', () => {
    it('sinh cùng một hash cho cùng payload object', () => {
      expect(computeIdempotencyFingerprint({ name: 'MacBook' })).toBe(
        computeIdempotencyFingerprint({ name: 'MacBook' }),
      );
    });

    it('sinh hash khác nhau cho payload khác nhau', () => {
      expect(computeIdempotencyFingerprint({ name: 'MacBook M3' })).not.toBe(
        computeIdempotencyFingerprint({ name: 'MacBook M4' }),
      );
    });

    it('xử lý chuỗi string trực tiếp không cần double JSON stringify', () => {
      const hash = computeIdempotencyFingerprint('raw-string-payload');
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
    });
  });

  describe('buildIdempotencyKey', () => {
    it('kết hợp đầy đủ scope khi được truyền', () => {
      const key = buildIdempotencyKey('k-001', 'admin:products:usr-1');
      expect(key).toBe('idempotency:admin:products:usr-1:k-001');
    });

    it('tương thích ngược khi không có scope', () => {
      expect(buildIdempotencyKey('k-001')).toBe('idempotency:k-001');
    });

    it('tương thích khi scope rỗng', () => {
      expect(buildIdempotencyKey('k-001', '')).toBe('idempotency:k-001');
    });
  });
});
