import { describe, it, expect, vi } from 'vitest';
import { OnRowErrorPolicy, VoucherType } from '@prisma/client';
import { VoucherImportStrategy } from './voucher-import.strategy.js';

describe('VoucherImportStrategy', () => {
  const strategy = new VoucherImportStrategy();

  describe('validateHeaders', () => {
    it('should validate required headers correctly', () => {
      const valid = strategy.validateHeaders([
        'code',
        'name',
        'type',
        'value',
        'totalLimit',
        'startsAt',
        'endsAt',
      ]);
      expect(valid.isValid).toBe(true);

      const invalid = strategy.validateHeaders(['code', 'name', 'value']);
      expect(invalid.isValid).toBe(false);
      expect(invalid.missingHeaders).toContain('type');
      expect(invalid.missingHeaders).toContain('totalLimit');
    });
  });

  describe('processBatch', () => {
    it('should upsert Voucher for valid rows and map FIXED to FIXED_AMOUNT', async () => {
      const mockUpsert = vi.fn().mockResolvedValue({});
      const mockTx = {
        voucher: { upsert: mockUpsert },
      } as any;

      const rows = [
        {
          code: 'SUMMER2026',
          name: 'Giảm giá mùa hè',
          type: 'FIXED', // alias of FIXED_AMOUNT
          value: '50000',
          totalLimit: '1000',
          startsAt: '2026-06-01T00:00:00Z',
          endsAt: '2026-06-30T23:59:59Z',
        },
        {
          code: 'FLASH50',
          name: 'Flash sale 50%',
          type: 'PERCENTAGE',
          value: '50',
          totalLimit: '500',
          startsAt: '2026-06-01T00:00:00Z',
          endsAt: '2026-06-30T23:59:59Z',
        },
        {
          code: 'EXPIRED_VOUCHER',
          name: 'Sai ngày',
          type: 'PERCENTAGE',
          value: '10',
          totalLimit: '100',
          startsAt: '2026-07-01T00:00:00Z',
          endsAt: '2026-06-01T00:00:00Z', // endsAt < startsAt
        },
      ];

      const result = await strategy.processBatch(
        mockTx,
        rows,
        1,
        OnRowErrorPolicy.SKIP_ROW,
      );

      expect(result.processedCount).toBe(3);
      expect(result.importedCount).toBe(2);
      expect(result.errorCount).toBe(1);
      expect(mockUpsert).toHaveBeenCalledTimes(2);

      // Verify the first upsert used FIXED_AMOUNT
      const firstCallArg = mockUpsert.mock.calls[0][0];
      expect(firstCallArg.create.type).toBe(VoucherType.FIXED_AMOUNT);
      expect(result.affectedProductIds).toEqual([]);
    });

    it('should throw an exception when REJECT_FILE is enabled and row is invalid', async () => {
      const mockTx = { voucher: { upsert: vi.fn() } } as any;
      const rows = [{ code: 'INVALID', name: '', type: 'FIXED', value: '10' }];

      await expect(
        strategy.processBatch(mockTx, rows, 1, OnRowErrorPolicy.REJECT_FILE),
      ).rejects.toThrow(/Import aborted at row 1/);
    });
  });
});
