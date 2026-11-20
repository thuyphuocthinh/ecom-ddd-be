import { describe, it, expect, vi } from 'vitest';
import { HashUtil } from './hash.util.js';

describe('HashUtil', () => {
  it('should hash and compare passwords correctly', async () => {
    const plainText = 'my-super-secret-password';
    const hash = await HashUtil.hashPassword(plainText);

    expect(hash).not.toBe(plainText);

    const isMatch = await HashUtil.comparePassword(plainText, hash);
    expect(isMatch).toBe(true);

    const isFalseMatch = await HashUtil.comparePassword('wrong-password', hash);
    expect(isFalseMatch).toBe(false);
  });

  it('should hash with sha256 deterministically', () => {
    // Well-known digest of "abc"
    expect(HashUtil.sha256('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(HashUtil.sha256('abc')).toBe(HashUtil.sha256('abc'));
    expect(HashUtil.sha256('abd')).not.toBe(HashUtil.sha256('abc'));
  });

  it('should generate random token of given length', () => {
    const token = HashUtil.generateRandomToken(16);
    // 16 bytes = 32 hex characters
    expect(token.length).toBe(32);
  });

  describe('generateRandomPassword', () => {
    it('generates a password of default 16 characters', () => {
      const password = HashUtil.generateRandomPassword();
      expect(password).toHaveLength(16);
      expect(typeof password).toBe('string');
    });

    it('generates a password of requested custom length', () => {
      expect(HashUtil.generateRandomPassword(24)).toHaveLength(24);
      expect(HashUtil.generateRandomPassword(12)).toHaveLength(12);
    });

    it('only contains allowed character set', () => {
      const allowedChars =
        /^[ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%^&*]+$/;
      for (let i = 0; i < 50; i++) {
        const password = HashUtil.generateRandomPassword(16);
        expect(password).toMatch(allowedChars);
      }
    });
  });

  it('should generate OTP with correct length, digits only', () => {
    for (let i = 0; i < 200; i++) {
      expect(HashUtil.generateOTP(6)).toMatch(/^\d{6}$/);
    }
  });

  it('should use the whole 10^6 space, leading zeros included', () => {
    // P(no code starts with 0 in 5000 draws) = 0.9^5000, i.e. never
    const codes = Array.from({ length: 5000 }, () => HashUtil.generateOTP(6));
    expect(codes.some((code) => code.startsWith('0'))).toBe(true);
  });

  it('should draw OTPs from the CSPRNG, never from Math.random', () => {
    const math = vi.spyOn(Math, 'random');
    HashUtil.generateOTP(6);
    expect(math).not.toHaveBeenCalled();
    math.mockRestore();
  });

  it('should compute a keyed HMAC-SHA256 digest', () => {
    // RFC 4231 test case 2
    expect(HashUtil.hmacSha256('Jefe', 'what do ya want for nothing?')).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
    expect(HashUtil.hmacSha256('key-a', 'value')).not.toBe(
      HashUtil.hmacSha256('key-b', 'value'),
    );
    // Buffer input and base64url encoding
    const b64url = HashUtil.hmacSha256(
      'secret',
      Buffer.from('payload'),
      'base64url',
    );
    expect(typeof b64url).toBe('string');
    expect(b64url).not.toContain('+');
    expect(b64url).not.toContain('/');
  });

  describe('timingSafeEqual', () => {
    it('returns true when two strings match identically', () => {
      expect(
        HashUtil.timingSafeEqual('my-secret-token', 'my-secret-token'),
      ).toBe(true);
    });

    it('returns false when string lengths or contents differ', () => {
      expect(HashUtil.timingSafeEqual('short', 'longer-string')).toBe(false);
      expect(HashUtil.timingSafeEqual('token-a', 'token-b')).toBe(false);
    });

    it('supports Buffer comparison in constant time', () => {
      const bufA = Buffer.from('test-signature');
      const bufB = Buffer.from('test-signature');
      const bufC = Buffer.from('diff-signature');
      expect(HashUtil.timingSafeEqual(bufA, bufB)).toBe(true);
      expect(HashUtil.timingSafeEqual(bufA, bufC)).toBe(false);
    });

    it('returns false safely for invalid non-string non-buffer inputs', () => {
      // @ts-expect-error test invalid inputs
      expect(HashUtil.timingSafeEqual(null, 'test')).toBe(false);
      // @ts-expect-error test invalid inputs
      expect(HashUtil.timingSafeEqual('test', undefined)).toBe(false);
      // @ts-expect-error test invalid inputs
      expect(HashUtil.timingSafeEqual(12345, 12345)).toBe(false);
    });
  });

  describe('md5', () => {
    it('computes 16-char hex digest by default', () => {
      const hash = HashUtil.md5('hello world');
      expect(hash).toHaveLength(16);
      expect(typeof hash).toBe('string');
    });

    it('computes full 32-char hex digest when length is 0 or 32', () => {
      const hash = HashUtil.md5('hello world', 32);
      expect(hash).toHaveLength(32);
    });

    it('serializes objects consistently and deterministically regardless of key order', () => {
      const hash1 = HashUtil.md5({ a: 1, b: 'test' });
      const hash2 = HashUtil.md5({ b: 'test', a: 1 });
      expect(hash1).toBe(hash2);
    });
  });
});
