import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ElasticsearchCatalogService } from './infrastructure/elasticsearch/elasticsearch-catalog.service.js';
import { SearchProductsHandler } from './application/queries/search-products.handler.js';
import { SuggestProductsHandler } from './application/queries/suggest-products.handler.js';
import { ProductSearchSyncListener } from './application/listeners/product-search-sync.listener.js';
import { SearchProductsQuery } from './application/queries/search-products.query.js';
import { SuggestProductsQuery } from './application/queries/suggest-products.query.js';
import {
  PRODUCT_DELETED,
  PRODUCT_UPDATED,
} from './domain/events/product-events.js';
import {
  Product,
  Price,
  SkuAttributes,
  ProductStatus,
  CatalogDomainException,
} from './domain/index.js';
import type { IEventBus } from '@/core/index.js';

describe('Elasticsearch Catalog Acceptance Criteria (AC-35 to AC-39)', () => {
  const createProduct = (id: string, name: string) => {
    const prod = Product.create({ categoryId: 'c1', name }, id);
    prod.addSku(
      {
        price: Price.create(150000),
        attributes: SkuAttributes.create({ color: 'black' }),
        skuCode: `sku-${id}`,
      },
      `sku-${id}`,
    );
    prod.publish();
    return prod;
  };

  describe('AC-35: Shopee Autocomplete (GET /catalog/products/suggest)', () => {
    let esServiceMock: any;
    let configServiceMock: any;
    let catalogService: ElasticsearchCatalogService;
    let suggestHandler: SuggestProductsHandler;

    beforeEach(() => {
      esServiceMock = {
        client: {
          search: vi.fn(),
        },
      };
      configServiceMock = {
        get: vi.fn().mockReturnValue('products'),
      };
      catalogService = new ElasticsearchCatalogService(
        esServiceMock,
        configServiceMock,
      );
      suggestHandler = new SuggestProductsHandler(catalogService);
    });

    it('returns empty results when query is empty or whitespace without calling ES', async () => {
      const result = await suggestHandler.execute(
        new SuggestProductsQuery('   '),
      );
      expect(result).toEqual({ query: '', categories: [], products: [] });
      expect(esServiceMock.client.search).not.toHaveBeenCalled();
    });

    it('queries ES with edge_ngram and returns top categories and preview products', async () => {
      esServiceMock.client.search.mockResolvedValue({
        hits: {
          hits: [
            {
              _source: {
                id: 'prod_1',
                name: 'Áo polo nam thể thao',
                slug: 'ao-polo-nam-the-thao',
                thumbnail: 'thumb.jpg',
                minPrice: 189000,
              },
            },
          ],
        },
        aggregations: {
          suggestedCategories: {
            buckets: [{ key: 'Thời Trang Nam', doc_count: 42 }],
          },
        },
      });

      const result = await suggestHandler.execute(
        new SuggestProductsQuery('ao po', 4),
      );

      expect(esServiceMock.client.search).toHaveBeenCalledWith(
        expect.objectContaining({
          index: 'products',
          query: {
            bool: {
              must: [
                {
                  match: {
                    'name.edge_ngram': { query: 'ao po', operator: 'and' },
                  },
                },
              ],
              filter: [{ term: { status: ProductStatus.PUBLISHED } }],
            },
          },
        }),
      );
      expect(result.query).toBe('ao po');
      expect(result.categories).toEqual([
        { id: 'Thời Trang Nam', name: 'Thời Trang Nam', count: 42 },
      ]);
      expect(result.products).toHaveLength(1);
      expect(result.products[0].id).toBe('prod_1');
    });
  });

  describe('AC-36: Vietnamese Unaccented & Fuzzy Search', () => {
    let esServiceMock: any;
    let configServiceMock: any;
    let catalogService: ElasticsearchCatalogService;

    beforeEach(() => {
      esServiceMock = {
        client: {
          search: vi.fn().mockResolvedValue({ hits: { total: 1, hits: [] } }),
        },
      };
      configServiceMock = {
        get: vi.fn().mockReturnValue('products'),
      };
      catalogService = new ElasticsearchCatalogService(
        esServiceMock,
        configServiceMock,
      );
    });

    it('builds multi_match query with operator: and, fuzziness: AUTO and name^5 boosting', async () => {
      await catalogService.searchByPage({
        search: 'samsugn',
        page: 1,
        limit: 10,
        sort: 'relevance',
      });

      expect(esServiceMock.client.search).toHaveBeenCalledWith(
        expect.objectContaining({
          query: {
            bool: {
              must: [
                {
                  multi_match: {
                    query: 'samsugn',
                    fields: ['name^5', 'categoryName^2', 'description^1'],
                    type: 'best_fields',
                    fuzziness: 'AUTO',
                    prefix_length: 1,
                    operator: 'and',
                  },
                },
              ],
              should: [
                {
                  match_phrase: {
                    name: {
                      query: 'samsugn',
                      boost: 3,
                    },
                  },
                },
              ],
              filter: [{ term: { status: ProductStatus.PUBLISHED } }],
            },
          },
        }),
      );
    });
  });

  describe('AC-37: Cursor Pagination via search_after', () => {
    let esServiceMock: any;
    let configServiceMock: any;
    let catalogService: ElasticsearchCatalogService;

    beforeEach(() => {
      esServiceMock = {
        client: {
          get: vi.fn(),
          search: vi.fn(),
        },
      };
      configServiceMock = {
        get: vi.fn().mockReturnValue('products'),
      };
      catalogService = new ElasticsearchCatalogService(
        esServiceMock,
        configServiceMock,
      );
    });

    it('queries with search_after using anchor createdAt timestamp and id', async () => {
      const anchorTime = '2026-10-31T08:00:00.000Z';
      esServiceMock.client.get.mockResolvedValue({
        found: true,
        _source: { id: 'p1', createdAt: anchorTime },
      });
      esServiceMock.client.search.mockResolvedValue({
        hits: {
          hits: [{ _id: 'p2' }, { _id: 'p3' }, { _id: 'p4' }],
        },
      });

      const result = await catalogService.searchByCursor({
        limit: 2,
        cursor: 'p1',
      });

      expect(esServiceMock.client.search).toHaveBeenCalledWith(
        expect.objectContaining({
          search_after: [new Date(anchorTime).getTime(), 'p1'],
          size: 3,
          sort: [{ createdAt: { order: 'desc' } }, { id: { order: 'desc' } }],
        }),
      );
      expect(result.productIds).toEqual(['p2', 'p3']);
      expect(result.hasMore).toBe(true);
      expect(result.nextCursor).toBe('p3');
    });

    it('rejects with CAT-017 when cursor is not found', async () => {
      esServiceMock.client.get.mockResolvedValue({ found: false });

      await expect(
        catalogService.searchByCursor({ limit: 10, cursor: 'invalid_id' }),
      ).rejects.toThrowError(CatalogDomainException);
    });
  });

  describe('AC-38: Async Outbox & RabbitMQ Sync', () => {
    let busMock: Partial<IEventBus>;
    let prismaMock: any;
    let esCatalogMock: any;
    let listener: ProductSearchSyncListener;

    beforeEach(() => {
      busMock = { subscribe: vi.fn() };
      prismaMock = { product: { findUnique: vi.fn() } };
      esCatalogMock = {
        upsertProduct: vi.fn(),
        removeProduct: vi.fn(),
      };
      listener = new ProductSearchSyncListener(
        busMock as IEventBus,
        prismaMock,
        esCatalogMock,
      );
    });

    it('removes product from Elasticsearch when PRODUCT_DELETED event arrives', async () => {
      await listener.handle({
        id: 'e1',
        name: PRODUCT_DELETED,
        occurredAt: new Date(),
        data: { productId: 'p1' },
      });

      expect(esCatalogMock.removeProduct).toHaveBeenCalledWith('p1');
    });

    it('upserts product into Elasticsearch when product is PUBLISHED', async () => {
      const now = new Date();
      prismaMock.product.findUnique.mockResolvedValue({
        id: 'p1',
        name: 'Giày thể thao',
        description: 'Mô tả',
        slug: 'giay-the-thao',
        thumbnail: 'shoe.jpg',
        status: ProductStatus.PUBLISHED,
        categoryId: 'c1',
        category: { path: '/1/', name: 'Giày' },
        minPrice: 500000,
        createdAt: now,
        updatedAt: now,
        skus: [
          {
            id: 's1',
            price: 500000,
            compareAtPrice: null,
            stocks: [{ onHand: 5 }],
          },
        ],
      });

      await listener.handle({
        id: 'e2',
        name: PRODUCT_UPDATED,
        occurredAt: now,
        data: { productId: 'p1' },
      });

      expect(esCatalogMock.upsertProduct).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'p1',
          name: 'Giày thể thao',
          inStock: true,
          onSale: false,
          minPrice: 500000,
          skuPrices: [500000],
        }),
      );
    });
  });

  describe('AC-39: Automatic Fallback to PostgreSQL on Failure', () => {
    let productRepoMock: any;
    let categoryRepoMock: any;
    let esCatalogMock: any;
    let searchHandler: SearchProductsHandler;
    let suggestHandler: SuggestProductsHandler;

    beforeEach(() => {
      const prod = createProduct('p1', 'Product 1');
      productRepoMock = {
        searchByCursor: vi.fn().mockResolvedValue({
          data: [prod],
          meta: { hasMore: false, nextCursor: null },
        }),
        searchByPage: vi.fn().mockResolvedValue({
          data: [prod],
          meta: {
            page: 1,
            limit: 10,
            total: 1,
            totalCapped: false,
            hasMore: false,
          },
        }),
        findInStockSkuIds: vi.fn().mockResolvedValue(new Set(['sku-p1'])),
      };
      categoryRepoMock = { findById: vi.fn() };
      esCatalogMock = {
        searchByCursor: vi.fn().mockRejectedValue(new Error('ES cluster down')),
        searchByPage: vi.fn().mockRejectedValue(new Error('ES cluster down')),
        suggest: vi.fn().mockRejectedValue(new Error('ES cluster down')),
      };

      searchHandler = new SearchProductsHandler(
        productRepoMock,
        categoryRepoMock,
        esCatalogMock,
      );
      suggestHandler = new SuggestProductsHandler(esCatalogMock);
    });

    it('falls back to PostgreSQL for searchByCursor when ES fails', async () => {
      const result = await searchHandler.execute(
        new SearchProductsQuery({ limit: 10, sort: 'newest' }),
      );

      expect(esCatalogMock.searchByCursor).toHaveBeenCalled();
      expect(productRepoMock.searchByCursor).toHaveBeenCalled();
      expect(result.data).toHaveLength(1);
    });

    it('falls back to PostgreSQL for searchByPage when ES fails', async () => {
      const result = await searchHandler.execute(
        new SearchProductsQuery({ limit: 10, page: 1, sort: 'newest' }),
      );

      expect(esCatalogMock.searchByPage).toHaveBeenCalled();
      expect(productRepoMock.searchByPage).toHaveBeenCalled();
      expect(result.data).toHaveLength(1);
    });

    it('returns empty suggestions gracefully when ES fails during suggest', async () => {
      const result = await suggestHandler.execute(
        new SuggestProductsQuery('ao po', 4),
      );

      expect(esCatalogMock.suggest).toHaveBeenCalled();
      expect(result).toEqual({ query: 'ao po', categories: [], products: [] });
    });
  });
});
