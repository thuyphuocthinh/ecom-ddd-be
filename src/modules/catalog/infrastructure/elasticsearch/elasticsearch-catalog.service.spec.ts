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
});
