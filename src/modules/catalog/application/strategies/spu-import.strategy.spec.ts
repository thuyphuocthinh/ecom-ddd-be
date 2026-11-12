import { describe, it, expect, vi } from 'vitest';
import { OnRowErrorPolicy, ProductStatus } from '@prisma/client';
import { SpuImportStrategy } from './spu-import.strategy.js';

describe('SpuImportStrategy', () => {
  const strategy = new SpuImportStrategy();

  describe('validateHeaders', () => {
    it('should validate required headers correctly', () => {
      const valid = strategy.validateHeaders([
        'name',
        'slug',
        'categoryId',
        'description',
        'status',
      ]);
      expect(valid.isValid).toBe(true);

      const invalid = strategy.validateHeaders(['name', 'description']);
      expect(invalid.isValid).toBe(false);
      expect(invalid.missingHeaders).toContain('slug');
      expect(invalid.missingHeaders).toContain('categoryId');
    });
  });

  describe('processBatch', () => {
    it('should upsert valid SPU rows and record errors for invalid rows (SKIP_ROW)', async () => {
      const mockUpsert = vi
        .fn()
        .mockImplementation((args) =>
          Promise.resolve({ id: `id_${args.where.slug}` }),
        );
      const mockTx = {
        product: {
          upsert: mockUpsert,
        },
      } as any;

      const rows: Record<string, string>[] = [
        {
          name: 'Áo thun cotton',
          slug: 'ao-thun-cotton',
          categoryId: 'cat_clothing',
          description: 'Áo chất lượng cao',
          status: 'PUBLISHED',
        },
        {
          name: '', // Missing name
          slug: 'invalid-prod',
          categoryId: 'cat_clothing',
        },
        {
          name: 'Quần jeans',
          slug: '', // Empty slug -> should slugify name
          categoryId: 'cat_clothing',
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
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].row).toBe(2);
      expect(result.errors[0].field).toBe('name');
      expect(mockUpsert).toHaveBeenCalledTimes(2);
      expect(result.affectedProductIds).toEqual([
        'id_ao-thun-cotton',
        'id_quan-jeans',
      ]);
    });

    it('should throw an exception when REJECT_FILE is enabled and row is invalid', async () => {
      const mockTx = { product: { upsert: vi.fn() } } as any;
      const rows = [{ name: '', categoryId: 'cat_1' }];

      await expect(
        strategy.processBatch(mockTx, rows, 1, OnRowErrorPolicy.REJECT_FILE),
      ).rejects.toThrow(/Import aborted at row 1/);
    });
  });
});
