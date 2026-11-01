import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ProductController } from './product.controller.js';
import type { QueryBus } from '@nestjs/cqrs';
import { SuggestProductsQuery } from '../../application/queries/suggest-products.query.js';

describe('ProductController (Public Storefront)', () => {
  let queryBusMock: Partial<QueryBus>;
  let controller: ProductController;

  beforeEach(() => {
    queryBusMock = {
      execute: vi.fn(),
    };
    controller = new ProductController(queryBusMock as QueryBus);
  });

  describe('GET /catalog/products/suggest (AC-35)', () => {
    it('executes SuggestProductsQuery and transforms response', async () => {
      vi.mocked(queryBusMock.execute!).mockResolvedValue({
        query: 'ao po',
        categories: [{ id: 'cat_1', name: 'Thời Trang Nam', count: 42 }],
        products: [
          {
            id: 'p1',
            name: 'Áo polo nam thể thao',
            slug: 'ao-polo-nam-the-thao',
            thumbnail: 'https://cdn.example.com/polo.jpg',
            minPrice: 189000,
          },
        ],
      });

      const response = await controller.suggest({ q: 'ao po', limit: 4 });

      expect(queryBusMock.execute).toHaveBeenCalledWith(
        new SuggestProductsQuery('ao po', 4),
      );
      expect(response.query).toBe('ao po');
      expect(response.categories).toHaveLength(1);
      expect(response.categories[0]).toEqual({
        id: 'cat_1',
        name: 'Thời Trang Nam',
        count: 42,
      });
      expect(response.products).toHaveLength(1);
      expect(response.products[0].id).toBe('p1');
    });

    it('handles empty query parameter gracefully', async () => {
      vi.mocked(queryBusMock.execute!).mockResolvedValue({
        query: '',
        categories: [],
        products: [],
      });

      const response = await controller.suggest({});

      expect(queryBusMock.execute).toHaveBeenCalledWith(
        new SuggestProductsQuery('', 4),
      );
      expect(response).toEqual({
        query: '',
        categories: [],
        products: [],
      });
    });
  });
});
