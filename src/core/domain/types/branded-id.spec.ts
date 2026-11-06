import { describe, it, expect } from 'vitest';
import {
  toOrderId,
  toUserId,
  toSkuCode,
  type OrderId,
  type UserId,
  type SkuCode,
} from './branded-id.js';
import { DomainException } from '../exceptions/domain.exception.js';
import { CoreErrorCodes } from '../exceptions/error-codes.js';

describe('Branded Types', () => {
  describe('toOrderId', () => {
    it('accepts valid UUID string and casts to OrderId', () => {
      const validUuid = '123e4567-e89b-12d3-a456-426614174000';
      const orderId: OrderId = toOrderId(validUuid);
      expect(orderId).toBe(validUuid);
    });

    it('trims leading/trailing whitespace', () => {
      const validUuid = '123e4567-e89b-12d3-a456-426614174000';
      const orderId = toOrderId(`  ${validUuid}  `);
      expect(orderId).toBe(validUuid);
    });

    it('throws DomainException with VALIDATION_ERROR code on invalid UUID', () => {
      expect(() => toOrderId('invalid-uuid')).toThrow(DomainException);
      try {
        toOrderId('invalid-uuid');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(DomainException);
        const domainErr = err as DomainException;
        expect(domainErr.code).toBe(CoreErrorCodes.VALIDATION_ERROR.code);
        expect(domainErr.message).toContain('Mã đơn hàng không hợp lệ');
      }
    });

    it('throws DomainException on empty string', () => {
      expect(() => toOrderId('')).toThrow(DomainException);
    });
  });

  describe('toUserId', () => {
    it('accepts valid UUID string and casts to UserId', () => {
      const validUuid = '550e8400-e29b-41d4-a716-446655440000';
      const userId: UserId = toUserId(validUuid);
      expect(userId).toBe(validUuid);
    });

    it('throws DomainException on invalid format', () => {
      expect(() => toUserId('not-a-uuid')).toThrow(DomainException);
    });
  });

  describe('toSkuCode', () => {
    it('accepts valid SKU code and normalizes to uppercase', () => {
      const sku: SkuCode = toSkuCode('sku-iphone-15');
      expect(sku).toBe('SKU-IPHONE-15');
    });

    it('throws DomainException on invalid characters or too short', () => {
      expect(() => toSkuCode('ab')).toThrow(DomainException);
      expect(() => toSkuCode('sku@invalid!')).toThrow(DomainException);
      expect(() => toSkuCode('')).toThrow(DomainException);
    });
  });
});
