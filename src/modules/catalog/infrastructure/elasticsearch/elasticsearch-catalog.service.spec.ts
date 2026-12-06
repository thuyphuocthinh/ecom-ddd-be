import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { ElasticsearchService } from '@/core/infrastructure/elasticsearch/elasticsearch.service.js';
import { CursorTokenUtil } from '@/core/index.js';
import { ElasticsearchCatalogService } from './elasticsearch-catalog.service.js';
import type { ProductIndexDocument } from '../../domain/types/product-index.types.js';
import { CatalogDomainException } from '../../domain/index.js';

describe('ElasticsearchCatalogService', () => {
  let esServiceMock: Partial<ElasticsearchService>;
  let configServiceMock: Partial<ConfigService>;
  let clientMock: {
    indices: {
      exists: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
    };
    search: ReturnType<typeof vi.fn>;
    get: ReturnType<typeof vi.fn>;
    index: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    bulk: ReturnType<typeof vi.fn>;
  };
  let service: ElasticsearchCatalogService;

  beforeEach(() => {
    clientMock = {
      indices: {
        exists: vi.fn(),
        create: vi.fn(),
      },
      search: vi.fn(),
      get: vi.fn(),
      index: vi.fn(),
      delete: vi.fn(),
      bulk: vi.fn(),
    };

    esServiceMock = {
      client: clientMock as unknown as ElasticsearchService['client'],
    };

    configServiceMock = {
      get: vi.fn((key: string) => {
        if (key === 'ELASTICSEARCH_PRODUCT_INDEX') return 'products';
        return undefined;
      }) as unknown as ConfigService['get'],
    };

    service = new ElasticsearchCatalogService(
      esServiceMock as ElasticsearchService,
      configServiceMock as ConfigService,
    );
  });

  describe('ensureIndexExists', () => {
    it('creates index when it does not exist', async () => {
      clientMock.indices.exists.mockResolvedValue(false);
      clientMock.indices.create.mockResolvedValue({ acknowledged: true });

      await service.ensureIndexExists();

      expect(clientMock.indices.exists).toHaveBeenCalledWith({
        index: 'products',
      });
      expect(clientMock.indices.create).toHaveBeenCalledWith(
        expect.objectContaining({ index: 'products' }),
      );
    });

    it('does not create index when it already exists', async () => {
      clientMock.indices.exists.mockResolvedValue(true);

      await service.ensureIndexExists();

      expect(clientMock.indices.exists).toHaveBeenCalledWith({
        index: 'products',
      });
      expect(clientMock.indices.create).not.toHaveBeenCalled();
    });
  });

  describe('searchByCursor', () => {
    it('searches with newest sort and without search_after when cursor is undefined', async () => {
      clientMock.search.mockResolvedValue({
        hits: {
          hits: [{ _id: 'prod_1' }, { _id: 'prod_2' }],
        },
      });

      const result = await service.searchByCursor({ limit: 2 });

      expect(clientMock.search).toHaveBeenCalledWith(
        expect.objectContaining({
          index: 'products',
          size: 3,
          sort: [{ createdAt: { order: 'desc' } }, { id: { order: 'desc' } }],
          search_after: undefined,
        }),
      );
      expect(result.productIds).toEqual(['prod_1', 'prod_2']);
      expect(result.hasMore).toBe(false);
      expect(result.nextCursor).toBeNull();
    });

    it('uses search_after when cursor is provided', async () => {
      const createdAt = '2026-10-31T10:00:00.000Z';
      clientMock.get.mockResolvedValue({
        found: true,
        _source: { id: 'prod_1', createdAt },
      });
      clientMock.search.mockResolvedValue({
        hits: {
          hits: [{ _id: 'prod_2' }, { _id: 'prod_3' }, { _id: 'prod_4' }],
        },
      });

      const result = await service.searchByCursor({
        limit: 2,
        cursor: 'prod_1',
      });

      expect(clientMock.get).toHaveBeenCalledWith(
        expect.objectContaining({ index: 'products', id: 'prod_1' }),
      );
      expect(clientMock.search).toHaveBeenCalledWith(
        expect.objectContaining({
          search_after: [new Date(createdAt).getTime(), 'prod_1'],
        }),
      );
      expect(result.hasMore).toBe(true);
      expect(result.productIds).toEqual(['prod_2', 'prod_3']);
      expect(result.nextCursor).toBe('prod_3');
    });

    it('throws CatalogDomainException when cursor product is not found', async () => {
      clientMock.get.mockResolvedValue({ found: false });

      await expect(
        service.searchByCursor({ limit: 10, cursor: 'non_existent' }),
      ).rejects.toThrowError(CatalogDomainException);
    });

    it('uses Opaque Token directly without calling client.get (O(1) optimization)', async () => {
      const anchorTime = '2026-10-31T10:00:00.000Z';
      const opaqueToken = CursorTokenUtil.encode({
        id: 'prod_1',
        createdAt: anchorTime,
      });

      clientMock.search.mockResolvedValue({
        hits: {
          hits: [
            {
              _id: 'prod_2',
              _source: { id: 'prod_2', createdAt: '2026-10-31T09:00:00.000Z' },
            },
            {
              _id: 'prod_3',
              _source: { id: 'prod_3', createdAt: '2026-10-31T08:00:00.000Z' },
            },
          ],
        },
      });

      const result = await service.searchByCursor({
        limit: 2,
        cursor: opaqueToken,
      });

      // Khẳng định: KHÔNG gọi client.get tra cứu anchor vì token đã có sẵn dữ liệu neo!
      expect(clientMock.get).not.toHaveBeenCalled();

      // Khẳng định: search_after nhận đúng timestamp và ID giải mã từ token
      expect(clientMock.search).toHaveBeenCalledWith(
        expect.objectContaining({
          search_after: [new Date(anchorTime).getTime(), 'prod_1'],
        }),
      );
      expect(result.productIds).toEqual(['prod_2', 'prod_3']);
    });
  });

  describe('searchByPage', () => {
    it('calculates from/size and maps total count', async () => {
      clientMock.search.mockResolvedValue({
        hits: {
          total: { value: 42 },
          hits: [{ _id: 'p1' }, { _id: 'p2' }],
        },
      });

      const result = await service.searchByPage({
        page: 2,
        limit: 10,
        sort: 'price_asc',
      });

      expect(clientMock.search).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 10,
          size: 10,
          sort: [
            { minPrice: { order: 'asc', missing: '_last' } },
            { id: { order: 'asc' } },
          ],
        }),
      );
      expect(result.total).toBe(42);
      expect(result.productIds).toEqual(['p1', 'p2']);
    });

    it('filters price ranges on skuPrices and uses desc id tie-breaker for price_desc', async () => {
      clientMock.search.mockResolvedValue({
        hits: { total: { value: 1 }, hits: [{ _id: 'p1' }] },
      });

      await service.searchByPage({
        page: 1,
        limit: 12,
        sort: 'price_desc',
        minPrice: 500000,
        maxPrice: 1500000,
      });

      expect(clientMock.search).toHaveBeenCalledWith(
        expect.objectContaining({
          query: {
            bool: {
              must: [{ match_all: {} }],
              filter: [
                { term: { status: 'PUBLISHED' } },
                { range: { skuPrices: { gte: 500000, lte: 1500000 } } },
              ],
            },
          },
          sort: [
            { minPrice: { order: 'desc', missing: '_last' } },
            { id: { order: 'desc' } },
          ],
        }),
      );
    });
  });

  describe('getCategoryCounts', () => {
    it('aggregates counts per child categoryPath using the shared filter query', async () => {
      clientMock.search.mockResolvedValue({
        aggregations: {
          byCategory: {
            buckets: {
              c_elec: { doc_count: 14 },
              c_fashion: { doc_count: 0 },
            },
          },
        },
      });

      const counts = await service.getCategoryCounts(
        [
          { id: 'c_elec', name: 'Điện tử', path: '/c_elec/' },
          { id: 'c_fashion', name: 'Thời trang', path: '/c_fashion/' },
          { id: 'c_empty', name: 'Trống', path: '/c_empty/' },
        ],
        { inStock: true, minPrice: 100000 },
      );

      expect(clientMock.search).toHaveBeenCalledWith(
        expect.objectContaining({
          index: 'products',
          size: 0,
          aggs: {
            byCategory: {
              filters: {
                filters: {
                  c_elec: { prefix: { categoryPath: '/c_elec/' } },
                  c_fashion: { prefix: { categoryPath: '/c_fashion/' } },
                  c_empty: { prefix: { categoryPath: '/c_empty/' } },
                },
              },
            },
          },
        }),
      );
      expect(counts).toEqual([
        { categoryId: 'c_elec', name: 'Điện tử', count: 14 },
        { categoryId: 'c_fashion', name: 'Thời trang', count: 0 },
        { categoryId: 'c_empty', name: 'Trống', count: 0 },
      ]);
    });
  });

  describe('suggest', () => {
    it('returns empty results for empty query', async () => {
      const result = await service.suggest('   ');
      expect(result).toEqual({ query: '', categories: [], products: [] });
      expect(clientMock.search).not.toHaveBeenCalled();
    });

    it('queries name.edge_ngram and parses aggregated categories and product hits', async () => {
      clientMock.search.mockResolvedValue({
        hits: {
          hits: [
            {
              _source: {
                id: 'p1',
                name: 'Áo polo nam',
                slug: 'ao-polo-nam',
                thumbnail: 'thumb.jpg',
                minPrice: 199000,
              },
            },
          ],
        },
        aggregations: {
          suggestedCategories: {
            buckets: [{ key: 'Thời trang nam', doc_count: 5 }],
          },
        },
      });

      const result = await service.suggest('ao p', 4);

      expect(clientMock.search).toHaveBeenCalledWith(
        expect.objectContaining({
          size: 4,
          aggs: expect.objectContaining({
            suggestedCategories: {
              terms: { field: 'categoryId', size: 3 },
              aggs: {
                categoryName: {
                  terms: { field: 'categoryName.keyword', size: 1 },
                },
              },
            },
          }),
        }),
      );
      expect(result.query).toBe('ao p');
      expect(result.products).toHaveLength(1);
      expect(result.products[0].name).toBe('Áo polo nam');
      expect(result.categories).toEqual([
        { id: 'Thời trang nam', name: 'Thời trang nam', count: 5 },
      ]);
    });
  });

  describe('upsertProduct & removeProduct', () => {
    it('indexes product document', async () => {
      const doc = {
        id: 'p1',
        name: 'Product 1',
      } as unknown as ProductIndexDocument;
      await service.upsertProduct(doc);
      expect(clientMock.index).toHaveBeenCalledWith({
        index: 'products',
        id: 'p1',
        document: doc,
      });
    });

    it('deletes product document ignoring 404', async () => {
      await service.removeProduct('p1');
      expect(clientMock.delete).toHaveBeenCalledWith(
        { index: 'products', id: 'p1' },
        { ignore: [404] },
      );
    });
  });

  describe('bulkUpsertProducts', () => {
    it('returns zeroes without calling bulk when inputs are empty', async () => {
      const result = await service.bulkUpsertProducts([], []);
      expect(result).toEqual({
        indexed: 0,
        removed: 0,
        conflicts: 0,
        errors: [],
      });
      expect(clientMock.bulk).not.toHaveBeenCalled();
    });

    it('executes bulk indexing with external versioning for published docs and deletion for removeIds', async () => {
      const docs: ProductIndexDocument[] = [
        {
          id: 'p1',
          name: 'Product 1',
          updatedAt: '2026-11-07T12:00:00.000Z',
        } as unknown as ProductIndexDocument,
      ];
      const removeIds = ['p2'];

      clientMock.bulk.mockResolvedValue({
        errors: false,
        items: [{ index: { status: 200 } }, { delete: { status: 200 } }],
      });

      const result = await service.bulkUpsertProducts(docs, removeIds);

      expect(clientMock.bulk).toHaveBeenCalledWith({
        refresh: false,
        operations: [
          {
            index: {
              _index: 'products',
              _id: 'p1',
              version: new Date('2026-11-07T12:00:00.000Z').getTime(),
              version_type: 'external_gte',
            },
          },
          docs[0],
          {
            delete: {
              _index: 'products',
              _id: 'p2',
            },
          },
        ],
      });
      expect(result).toEqual({
        indexed: 1,
        removed: 1,
        conflicts: 0,
        errors: [],
      });
    });

    it('handles version conflict (409) as benign conflict without throwing or counting as error', async () => {
      const docs: ProductIndexDocument[] = [
        {
          id: 'p1',
          name: 'Product 1',
          updatedAt: '2026-11-07T12:00:00.000Z',
        } as unknown as ProductIndexDocument,
      ];

      clientMock.bulk.mockResolvedValue({
        errors: true,
        items: [
          {
            index: {
              _id: 'p1',
              status: 409,
              error: {
                reason: 'version conflict, current version [12345] is higher',
              },
            },
          },
        ],
      });

      const result = await service.bulkUpsertProducts(docs);

      expect(result.conflicts).toBe(1);
      expect(result.indexed).toBe(0);
      expect(result.errors).toHaveLength(0);
    });

    it('captures partial failures in errors array without throwing an exception', async () => {
      const docs: ProductIndexDocument[] = [
        {
          id: 'p1',
          name: 'Product 1',
          updatedAt: '2026-11-07T12:00:00.000Z',
        } as unknown as ProductIndexDocument,
        {
          id: 'p2',
          name: 'Product 2',
          updatedAt: '2026-11-07T12:00:00.000Z',
        } as unknown as ProductIndexDocument,
      ];

      clientMock.bulk.mockResolvedValue({
        errors: true,
        items: [
          {
            index: {
              _id: 'p1',
              status: 200,
            },
          },
          {
            index: {
              _id: 'p2',
              status: 400,
              error: { reason: 'mapper_parsing_exception' },
            },
          },
        ],
      });

      const result = await service.bulkUpsertProducts(docs);

      expect(result.indexed).toBe(1);
      expect(result.errors).toEqual(['Doc p2 (400): mapper_parsing_exception']);
    });

    it('rethrows critical cluster or network exception to trigger queue retry', async () => {
      const docs: ProductIndexDocument[] = [
        {
          id: 'p1',
          name: 'Product 1',
          updatedAt: '2026-11-07T12:00:00.000Z',
        } as unknown as ProductIndexDocument,
      ];

      clientMock.bulk.mockRejectedValue(
        new Error('Connection timeout to ES cluster'),
      );

      await expect(service.bulkUpsertProducts(docs)).rejects.toThrow(
        'Connection timeout to ES cluster',
      );
    });
  });

  describe('rating filter and sort', () => {
    it('applies minRating range filter and rating_desc sort in searchByPage', async () => {
      clientMock.search.mockResolvedValue({
        hits: {
          total: { value: 1 },
          hits: [{ _id: 'prod_top' }],
        },
      });

      const result = await service.searchByPage({
        limit: 12,
        page: 1,
        sort: 'rating_desc',
        minRating: 4,
      });

      expect(clientMock.search).toHaveBeenCalledWith(
        expect.objectContaining({
          index: 'products',
          sort: [
            { ratingAvg: { order: 'desc' } },
            { reviewCount: { order: 'desc' } },
            { id: { order: 'desc' } },
          ],
          query: expect.objectContaining({
            bool: expect.objectContaining({
              filter: expect.arrayContaining([
                { range: { ratingAvg: { gte: 4 } } },
              ]),
            }),
          }),
        }),
      );
      expect(result).toEqual({ productIds: ['prod_top'], total: 1 });
    });
  });
});
