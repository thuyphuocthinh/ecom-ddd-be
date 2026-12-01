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
      description: null,
    });
    expect(await adapter.getProductFacets('cat-1', { inStock: true })).toEqual([
      { categoryId: 'cat-1', count: 5 },
    ]);
  });

  it('enriches getProductDetail with sanitized description and live SKU availableQty with graceful fallback', async () => {
    const stockAvailability = {
      getAvailable: vi
        .fn()
        .mockResolvedValueOnce(new Map([['sku-1', 7]]))
        .mockRejectedValueOnce(new Error('Redis offline')),
    };
    const enrichedAdapter = new CatalogMcpAdapter(
      queryBus as unknown as QueryBus,
      stockAvailability as never,
    );

    const productMock = {
      id: 'p-2',
      name: 'Áo Polo Cotton',
      slug: 'ao-polo-cotton',
      categoryName: 'Áo',
      description: '<p>Chất liệu <b>100% Cotton</b> co giãn 4 chiều.</p>',
      minPrice: 199000,
      onSale: false,
      discountPercent: 0,
      skus: [
        {
          id: 'sku-1',
          skuCode: 'POLO-M',
          price: { amount: 199000 },
          compareAtPrice: null,
          attributes: { toPlainObject: () => ({ size: 'M' }) },
        },
      ],
    };

    queryBus.execute
      .mockResolvedValueOnce({
        product: productMock,
        inStockSkuIds: new Set(['sku-1']),
      })
      .mockResolvedValueOnce({
        product: productMock,
        inStockSkuIds: new Set(['sku-1']),
      });

    const detail = await enrichedAdapter.getProductDetail('ao-polo-cotton');
    expect(detail.description).toBe('Chất liệu 100% Cotton co giãn 4 chiều.');
    expect(detail.skus[0].availableQty).toBe(7);

    const fallbackDetail =
      await enrichedAdapter.getProductDetail('ao-polo-cotton');
    expect(fallbackDetail.description).toBe(
      'Chất liệu 100% Cotton co giãn 4 chiều.',
    );
    expect(fallbackDetail.skus[0].availableQty).toBeUndefined();
  });
});
