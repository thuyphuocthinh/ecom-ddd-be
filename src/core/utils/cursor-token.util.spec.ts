import { describe, it, expect } from 'vitest';
import { CursorTokenUtil } from './cursor-token.util.js';
import { toOrderId } from '../domain/types/branded-id.js';
import { DomainException } from '../domain/exceptions/domain.exception.js';
import { CoreErrorCodes } from '../domain/exceptions/error-codes.js';

describe('CursorTokenUtil', () => {
  const validUuid = '123e4567-e89b-12d3-a456-426614174000';
  const orderId = toOrderId(validUuid);
  const createdAt = '2026-11-06T10:00:00.000Z';

  describe('computeFilterHash', () => {
    it('produces deterministic 8-char hex string', () => {
      const hash = CursorTokenUtil.computeFilterHash({
        status: 'PENDING',
        q: '3fa',
      });
      expect(hash).toHaveLength(8);
      expect(typeof hash).toBe('string');
    });

    it('produces identical hash regardless of key insertion order', () => {
      const hash1 = CursorTokenUtil.computeFilterHash({
        status: 'PENDING',
        paymentMethod: 'COD',
      });
      const hash2 = CursorTokenUtil.computeFilterHash({
        paymentMethod: 'COD',
        status: 'PENDING',
      });
      expect(hash1).toBe(hash2);
    });

    it('ignores null, undefined and empty string values', () => {
      const hash1 = CursorTokenUtil.computeFilterHash({ status: 'PENDING' });
      const hash2 = CursorTokenUtil.computeFilterHash({
        status: 'PENDING',
        q: '',
        extra: null,
        other: undefined,
      });
      expect(hash1).toBe(hash2);
    });

    it('produces different hash for different filter values', () => {
      const hash1 = CursorTokenUtil.computeFilterHash({ status: 'PENDING' });
      const hash2 = CursorTokenUtil.computeFilterHash({ status: 'CONFIRMED' });
      expect(hash1).not.toBe(hash2);
    });
  });

  describe('encode & decode', () => {
    it('successfully round-trips a valid cursor payload', () => {
      const filterHash = CursorTokenUtil.computeFilterHash({
        status: 'PENDING',
      });
      const token = CursorTokenUtil.encode({
        createdAt,
        id: orderId,
        filterHash,
      });

      expect(typeof token).toBe('string');
      expect(token).toContain('.');

      const decoded = CursorTokenUtil.decode(token, {
        expectedFilterHash: filterHash,
      });
      expect(decoded.createdAt).toBe(createdAt);
      expect(decoded.id).toBe(orderId);
      expect(decoded.filterHash).toBe(filterHash);
      expect(typeof decoded.issuedAt).toBe('number');
    });

    it('throws DomainException on invalid signature (tamper-proofing)', () => {
      const token = CursorTokenUtil.encode({ createdAt, id: orderId });
      const parts = token.split('.');
      // Alter signature
      const tamperedToken = `${parts[0]}.invalidSig123456789`;

      expect(() => CursorTokenUtil.decode(tamperedToken)).toThrow(
        DomainException,
      );
      try {
        CursorTokenUtil.decode(tamperedToken);
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(DomainException);
        const domainErr = err as DomainException;
        expect(domainErr.code).toBe(CoreErrorCodes.VALIDATION_ERROR.code);
        expect(domainErr.message).toContain('không hợp lệ hoặc đã bị thay đổi');
      }
    });

    it('throws DomainException on malformed token structure', () => {
      expect(() => CursorTokenUtil.decode('not-a-token')).toThrow(
        DomainException,
      );
      expect(() => CursorTokenUtil.decode('part1.part2.part3')).toThrow(
        DomainException,
      );
      expect(() => CursorTokenUtil.decode('')).toThrow(DomainException);
    });

    it('throws DomainException when token is expired (TTL check)', () => {
      const token = CursorTokenUtil.encode({ createdAt, id: orderId });

      // Max age 0ms means it's expired immediately
      expect(() => CursorTokenUtil.decode(token, { maxAgeMs: -1 })).toThrow(
        DomainException,
      );
      try {
        CursorTokenUtil.decode(token, { maxAgeMs: -1 });
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(DomainException);
        const domainErr = err as DomainException;
        expect(domainErr.code).toBe(CoreErrorCodes.VALIDATION_ERROR.code);
        expect(domainErr.message).toContain('đã hết hạn');
      }
    });

    it('throws DomainException when filterHash mismatches (Filter Binding)', () => {
      const pendingHash = CursorTokenUtil.computeFilterHash({
        status: 'PENDING',
      });
      const confirmedHash = CursorTokenUtil.computeFilterHash({
        status: 'CONFIRMED',
      });

      const token = CursorTokenUtil.encode({
        createdAt,
        id: orderId,
        filterHash: pendingHash,
      });

      // Request expects confirmedHash, but token holds pendingHash
      expect(() =>
        CursorTokenUtil.decode(token, { expectedFilterHash: confirmedHash }),
      ).toThrow(DomainException);

      try {
        CursorTokenUtil.decode(token, { expectedFilterHash: confirmedHash });
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(DomainException);
        const domainErr = err as DomainException;
        expect(domainErr.code).toBe(CoreErrorCodes.VALIDATION_ERROR.code);
        expect(domainErr.message).toContain('không khớp với bộ lọc dữ liệu');
      }
    });
  });

  describe('parse', () => {
    it('returns null for empty, whitespace, or undefined cursor', () => {
      expect(CursorTokenUtil.parse(undefined)).toBeNull();
      expect(CursorTokenUtil.parse(null)).toBeNull();
      expect(CursorTokenUtil.parse('')).toBeNull();
      expect(CursorTokenUtil.parse('   ')).toBeNull();
    });

    it('identifies legacy raw ID when no dot is present', () => {
      const rawId = 'raw-uuid-or-id-123';
      const parsed = CursorTokenUtil.parse(rawId);
      expect(parsed).toEqual({
        id: rawId,
        isLegacy: true,
      });
    });

    it('successfully parses an Opaque Token into ParsedCursor', () => {
      const filterHash = CursorTokenUtil.computeFilterHash({
        status: 'PENDING',
      });
      const token = CursorTokenUtil.encode({
        createdAt,
        id: orderId,
        filterHash,
      });

      const parsed = CursorTokenUtil.parse<typeof orderId>(token, {
        expectedFilterHash: filterHash,
      });
      expect(parsed).not.toBeNull();
      expect(parsed?.id).toBe(orderId);
      expect(parsed?.isLegacy).toBe(false);
      expect(parsed?.filterHash).toBe(filterHash);
      expect(parsed?.createdAt).toEqual(new Date(createdAt));
    });
  });

  describe('toPage', () => {
    const items = [
      { id: 'id-1', createdAt: new Date('2026-11-06T10:00:00.000Z') },
      { id: 'id-2', createdAt: new Date('2026-11-06T09:00:00.000Z') },
      { id: 'id-3', createdAt: new Date('2026-11-06T08:00:00.000Z') },
    ];

    it('slices data to limit and creates nextCursor when hasMore is true', () => {
      const page = CursorTokenUtil.toPage(items, 2, (row) => ({
        id: row.id,
        createdAt: row.createdAt,
      }));

      expect(page.data).toHaveLength(2);
      expect(page.meta.hasMore).toBe(true);
      expect(page.meta.nextCursor).not.toBeNull();
      expect(page.meta.nextCursor).toContain('.');

      const parsedNext = CursorTokenUtil.parse(page.meta.nextCursor);
      expect(parsedNext?.id).toBe('id-2');
      expect(parsedNext?.isLegacy).toBe(false);
    });

    it('sets hasMore to false and nextCursor to null when rows <= limit', () => {
      const page = CursorTokenUtil.toPage(items.slice(0, 2), 2, (row) => ({
        id: row.id,
        createdAt: row.createdAt,
      }));

      expect(page.data).toHaveLength(2);
      expect(page.meta.hasMore).toBe(false);
      expect(page.meta.nextCursor).toBeNull();
    });
  });
});
