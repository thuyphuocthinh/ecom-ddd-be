import { describe, it, expect, vi } from 'vitest';
import { OnRowErrorPolicy } from '@prisma/client';
import { SkuImportStrategy } from './sku-import.strategy.js';

describe('SkuImportStrategy', () => {
  const strategy = new SkuImportStrategy();

  describe('validateHeaders', () => {
    it('should validate required headers correctly', () => {
      const valid = strategy.validateHeaders([
        'skuCode',
        'productId',
        'price',
        'onHand',
        'attributes',
      ]);
      expect(valid.isValid).toBe(true);

      const invalid = strategy.validateHeaders(['skuCode', 'price']);
      expect(invalid.isValid).toBe(false);
      expect(invalid.missingHeaders).toContain('productId');
      expect(invalid.missingHeaders).toContain('onHand');
    });
  });

  describe('processBatch', () => {
    it('should upsert SKU and SkuStock for valid rows and recalculate minPrice', async () => {
      const mockSkuUpsert = vi.fn().mockResolvedValue({ id: 'sku_123' });
      const mockStockUpsert = vi.fn().mockResolvedValue({});
      const mockSkuAggregate = vi
        .fn()
        .mockResolvedValue({ _min: { price: 150000 } });
      const mockProductUpdate = vi.fn().mockResolvedValue({});
      const mockTx = {
        sku: { upsert: mockSkuUpsert, aggregate: mockSkuAggregate },
        skuStock: { upsert: mockStockUpsert },
        product: { update: mockProductUpdate },
      } as any;

      const rows: Record<string, string>[] = [
        {
          skuCode: 'TSHIRT-RED-M',
          productId: 'prod_1',
          price: '150000',
          onHand: '50',
          attributes: JSON.stringify({ color: 'Red', size: 'M' }),
        },
        {
          skuCode: '', // Missing skuCode
          productId: 'prod_1',
          price: '100',
          onHand: '10',
        },
        {
          skuCode: 'TSHIRT-BLUE-L',
          productId: 'prod_1',
          price: '-50', // Negative price
          onHand: '10',
        },
      ];

      const result = await strategy.processBatch(
        mockTx,
        rows,
        1,
        OnRowErrorPolicy.SKIP_ROW,
      );

      expect(result.processedCount).toBe(3);
      expect(result.importedCount).toBe(1);
      expect(result.errorCount).toBe(2);
      expect(mockSkuUpsert).toHaveBeenCalledTimes(1);
      expect(mockStockUpsert).toHaveBeenCalledTimes(1);
      expect(mockSkuAggregate).toHaveBeenCalledWith({
        where: { productId: 'prod_1' },
        _min: { price: true },
      });
      expect(mockProductUpdate).toHaveBeenCalledWith({
        where: { id: 'prod_1' },
        data: { minPrice: 150000 },
      });
      expect(result.affectedProductIds).toEqual(['prod_1']);
    });

    it('should throw an exception when REJECT_FILE is enabled and row is invalid', async () => {
      const mockTx = {
        sku: { upsert: vi.fn() },
        skuStock: { upsert: vi.fn() },
      } as any;
      const rows = [
        { skuCode: 'SKU-1', productId: 'p1', price: '-10', onHand: '5' },
      ];

      await expect(
        strategy.processBatch(mockTx, rows, 1, OnRowErrorPolicy.REJECT_FILE),
      ).rejects.toThrow(/Import aborted at row 1/);
    });
  });
});
