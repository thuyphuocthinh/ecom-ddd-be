import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryBus } from '@nestjs/cqrs';
import { CatalogMcpAdapter } from './catalog-mcp.adapter.js';

describe('CatalogMcpAdapter', () => {
  let queryBus: { execute: ReturnType<typeof vi.fn> };
  let adapter: CatalogMcpAdapter;

  beforeEach(() => {
    queryBus = { execute: vi.fn() };
    adapter = new CatalogMcpAdapter(queryBus as unknown as QueryBus);
  });

  it('maps SearchProductsQuery result into compact McpProductSummaryView items', async () => {
    queryBus.execute.mockResolvedValue({
      data: [
        {
          id: 'prod-1',
          name: 'Ao Hoodie',
          slug: 'ao-hoodie',
          categoryName: 'Ao Khoac',
          thumbnail: null,
          images: ['https://cdn.example.com/hoodie.jpg'],
          minPrice: 250000,
          onSale: true,
          discountPercent: 20,
          skus: [
            {
              id: 'sku-1',
              skuCode: 'HD-BLK-L',
              price: { amount: 250000 },
              compareAtPrice: { amount: 312500 },
              attributes: {
                toPlainObject: () => ({ color: 'Den', size: 'L' }),
              },
            },
            {
              id: 'sku-2',
              skuCode: 'HD-WHT-M',
              price: { amount: 260000 },
              compareAtPrice: null,
              attributes: {
                toPlainObject: () => ({ color: 'Trang', size: 'M' }),
              },
            },
          ],
        },
      ],
      meta: { page: 1, limit: 8, total: 1, hasMore: false },
      inStockSkuIds: new Set(['sku-1']),
    });

    const result = await adapter.searchProducts({
      search: 'hoodie',
      sort: 'relevance',
      page: 1,
      limit: 8,
    });

    expect(result).toEqual({
      items: [
        {
          id: 'prod-1',
          name: 'Ao Hoodie',
          slug: 'ao-hoodie',
          categoryName: 'Ao Khoac',
          thumbnailUrl: 'https://cdn.example.com/hoodie.jpg',
          minPrice: 250000,
          onSale: true,
          discountPercent: 20,
          inStock: true,
          skus: [
            {
              id: 'sku-1',
              skuCode: 'HD-BLK-L',
              price: 250000,
              compareAtPrice: 312500,
              attributes: { color: 'Den', size: 'L' },
              inStock: true,
            },
            {
              id: 'sku-2',
              skuCode: 'HD-WHT-M',
              price: 260000,
              compareAtPrice: null,
              attributes: { color: 'Trang', size: 'M' },
              inStock: false,
            },
          ],
        },
      ],
      meta: { page: 1, limit: 8, total: 1, hasMore: false },
    });
  });

  it('maps getCategories entities to minimal McpCategoryView fields', async () => {
    queryBus.execute.mockResolvedValue([
      { id: 'cat-1', name: 'Ao', slug: 'ao', parentId: null, path: '/cat-1/' },
    ]);

    const categories = await adapter.getCategories();

    expect(categories).toEqual([
      { id: 'cat-1', name: 'Ao', slug: 'ao', parentId: null },
    ]);
  });

  it('delegates suggestProducts, getProductDetail, and getProductFacets cleanly', async () => {
    queryBus.execute
      .mockResolvedValueOnce({ products: [{ id: 'p-1' }], categories: [] })
      .mockResolvedValueOnce({
        product: {
          id: 'p-1',
          name: 'Ao Hoodie',
          slug: 'ao-hoodie',
          categoryName: 'Ao',
          minPrice: 250000,
          onSale: false,
          discountPercent: 0,
          skus: [],
        },
        inStockSkuIds: new Set<string>(),
      })
      .mockResolvedValueOnce([{ categoryId: 'cat-1', count: 5 }]);

    expect(await adapter.suggestProducts('ao', 5)).toEqual({
      products: [{ id: 'p-1' }],
      categories: [],
    });
    expect(await adapter.getProductDetail('ao-hoodie')).toMatchObject({
      id: 'p-1',
      slug: 'ao-hoodie',
      inStock: false,
    });
    expect(await adapter.getProductFacets('cat-1', { inStock: true })).toEqual([
      { categoryId: 'cat-1', count: 5 },
    ]);
  });
});
