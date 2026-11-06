import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SuggestProductsHandler } from './suggest-products.handler.js';
import { SuggestProductsQuery } from './suggest-products.query.js';
import type { ElasticsearchCatalogService } from '../../infrastructure/elasticsearch/elasticsearch-catalog.service.js';

describe('SuggestProductsHandler', () => {
  let esServiceMock: Partial<ElasticsearchCatalogService>;
  let handler: SuggestProductsHandler;

  beforeEach(() => {
    esServiceMock = {
      suggest: vi.fn(),
    };
    handler = new SuggestProductsHandler(
      esServiceMock as ElasticsearchCatalogService,
    );
  });

  it('returns empty result when query is empty or whitespace', async () => {
    const result = await handler.execute(new SuggestProductsQuery('   '));
    expect(result).toEqual({ query: '', categories: [], products: [] });
    expect(esServiceMock.suggest).not.toHaveBeenCalled();
  });

  it('delegates to ElasticsearchCatalogService when query is present', async () => {
    const mockResult = {
      query: 'ao',
      categories: [{ id: 'cat_1', name: 'Thời trang', count: 10 }],
      products: [
        {
          id: 'p1',
          name: 'Áo sơ mi',
          slug: 'ao-so-mi',
          thumbnail: null,
          minPrice: 100000,
        },
      ],
    };
    vi.mocked(esServiceMock.suggest!).mockResolvedValue(mockResult);

    const result = await handler.execute(new SuggestProductsQuery('ao', 5));

    expect(esServiceMock.suggest).toHaveBeenCalledWith('ao', 5);
    expect(result).toEqual(mockResult);
  });

  it('gracefully degrades to empty results on service failure', async () => {
    vi.mocked(esServiceMock.suggest!).mockRejectedValue(
      new Error('Connection failed'),
    );

    const result = await handler.execute(new SuggestProductsQuery('ao'));

    expect(result).toEqual({ query: 'ao', categories: [], products: [] });
  });
});
