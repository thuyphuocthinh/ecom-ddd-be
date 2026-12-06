import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ElasticsearchService } from '@/core/infrastructure/elasticsearch/elasticsearch.service.js';
import {
  CatalogErrorCodes,
  CursorTokenUtil,
  type ParsedCursor,
} from '@/core/index.js';
import type { estypes } from '@elastic/elasticsearch';
import {
  CatalogDomainException,
  type CategoryProductCount,
} from '../../domain/index.js';
import { ProductStatus } from '../../domain/entities/product.entity.js';
import type {
  ProductSearchFilters,
  ProductSort,
  SearchProductsByCursorParams,
  SearchProductsByPageParams,
} from '../../domain/product-search.js';
import type {
  ProductIndexDocument,
  EsCursorSearchResult,
  EsPageSearchResult,
  ProductSuggestResult,
  ProductSuggestionItem,
  CategorySuggestionItem,
} from '../../domain/types/product-index.types.js';

export const PRODUCT_INDEX_MAPPING: {
  settings: estypes.IndicesIndexSettings;
  mappings: estypes.MappingTypeMapping;
} = {
  settings: {
    number_of_shards: 1,
    number_of_replicas: 0,
    analysis: {
      filter: {
        edge_ngram_filter: {
          type: 'edge_ngram',
          min_gram: 2,
          max_gram: 15,
        },
      },
      analyzer: {
        vietnamese_search_analyzer: {
          type: 'custom',
          tokenizer: 'standard',
          filter: ['lowercase', 'asciifolding'],
        },
        autocomplete_index_analyzer: {
          type: 'custom',
          tokenizer: 'standard',
          filter: ['lowercase', 'asciifolding', 'edge_ngram_filter'],
        },
      },
    },
  },
  mappings: {
    properties: {
      id: { type: 'keyword' },
      name: {
        type: 'text',
        analyzer: 'vietnamese_search_analyzer',
        fields: {
          edge_ngram: {
            type: 'text',
            analyzer: 'autocomplete_index_analyzer',
            search_analyzer: 'vietnamese_search_analyzer',
          },
          raw: { type: 'keyword' },
        },
      },
      description: {
        type: 'text',
        analyzer: 'vietnamese_search_analyzer',
      },
      slug: { type: 'keyword' },
      thumbnail: { type: 'keyword', index: false },
      status: { type: 'keyword' },
      categoryId: { type: 'keyword' },
      categoryPath: { type: 'keyword' },
      categoryName: {
        type: 'text',
        analyzer: 'vietnamese_search_analyzer',
        fields: { keyword: { type: 'keyword' } },
      },
      minPrice: { type: 'double' },
      skuPrices: { type: 'double' },
      inStock: { type: 'boolean' },
      onSale: { type: 'boolean' },
      ratingAvg: { type: 'double' },
      reviewCount: { type: 'integer' },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
};

@Injectable()
export class ElasticsearchCatalogService {
  private readonly logger = new Logger(ElasticsearchCatalogService.name);
  private readonly indexName: string;

  constructor(
    private readonly esService: ElasticsearchService,
    private readonly configService: ConfigService,
  ) {
    this.indexName =
      this.configService.get<string>('ELASTICSEARCH_PRODUCT_INDEX') ||
      'products';
  }

  getIndexName(): string {
    return this.indexName;
  }

  /**
   * Khởi tạo Index và Mapping nếu chưa tồn tại
   */
  async ensureIndexExists(): Promise<void> {
    try {
      const exists = await this.esService.client.indices.exists({
        index: this.indexName,
      });
      if (!exists) {
        this.logger.log(`Creating Elasticsearch index '${this.indexName}'...`);
        await this.esService.client.indices.create({
          index: this.indexName,
          settings: PRODUCT_INDEX_MAPPING.settings,
          mappings: PRODUCT_INDEX_MAPPING.mappings,
        });
        this.logger.log(
          `Elasticsearch index '${this.indexName}' created successfully.`,
        );
      }
    } catch (error) {
      this.logger.error(
        `Failed to ensure index '${this.indexName}': ${(error as Error).message}`,
      );
      throw error;
    }
  }

  /**
   * 1. PHÂN TRANG THEO CURSOR BẰNG `search_after` (Cho Storefront Infinite Scroll)
   * Tối ưu $O(1)$ efficiency: Trích xuất trực tiếp anchor từ Opaque Token, bỏ qua client.get
   */
  async searchByCursor(
    params: SearchProductsByCursorParams,
  ): Promise<EsCursorSearchResult> {
    const { limit, cursor } = params;
    const query = this.buildBoolQuery(params);

    let searchAfterValues: [number, string] | undefined;

    if (cursor !== undefined) {
      let parsed: ParsedCursor<string> | null = null;
      try {
        parsed = CursorTokenUtil.parse<string>(cursor);
      } catch {
        throw new CatalogDomainException(
          CatalogErrorCodes.INVALID_SEARCH_REQUEST,
          'cursor is not a product',
        );
      }

      if (parsed && !parsed.isLegacy && parsed.createdAt) {
        // Tối ưu O(1): Opaque Token hợp lệ -> Dùng ngay timestamp và id neo mà KHÔNG cần gọi Elasticsearch get
        searchAfterValues = [parsed.createdAt.getTime(), parsed.id];
      } else if (parsed?.isLegacy) {
        // Tương thích ngược: Legacy raw ID -> Tra cứu document neo từ Elasticsearch
        try {
          const anchor = await this.esService.client.get<ProductIndexDocument>({
            index: this.indexName,
            id: parsed.id,
            _source_includes: ['id', 'createdAt'],
          });

          if (!anchor.found || !anchor._source) {
            throw new CatalogDomainException(
              CatalogErrorCodes.INVALID_SEARCH_REQUEST,
              'cursor is not a product',
            );
          }

          const anchorTimeMillis = new Date(anchor._source.createdAt).getTime();
          searchAfterValues = [anchorTimeMillis, anchor._source.id];
        } catch (error) {
          if (error instanceof CatalogDomainException) throw error;
          throw new CatalogDomainException(
            CatalogErrorCodes.INVALID_SEARCH_REQUEST,
            'cursor is not a product',
          );
        }
      } else {
        throw new CatalogDomainException(
          CatalogErrorCodes.INVALID_SEARCH_REQUEST,
          'cursor is not a product',
        );
      }
    }

    const sortClause: estypes.Sort = [
      { createdAt: { order: 'desc' } },
      { id: { order: 'desc' } },
    ];

    // Chỉ định nạp các trường cần thiết phục vụ anchor neo trang tiếp theo
    const response = await this.esService.client.search<ProductIndexDocument>({
      index: this.indexName,
      query,
      sort: sortClause,
      size: limit + 1,
      search_after: searchAfterValues,
      _source_includes: ['id', 'createdAt'],
    });

    const hits = response.hits.hits ?? [];
    const hasMore = hits.length > limit;
    const keptHits = hits.slice(0, limit);

    const productIds: string[] = keptHits
      .map((h) => h._id)
      .filter((id): id is string => typeof id === 'string');

    // Sinh Opaque Token cho trang tiếp theo bằng CursorTokenUtil.encode
    let nextCursor: string | null = null;
    if (hasMore && keptHits.length > 0) {
      const lastHit = keptHits[keptHits.length - 1];
      const lastId = lastHit._id;
      const lastCreatedAt = lastHit._source?.createdAt;

      if (lastCreatedAt) {
        nextCursor = CursorTokenUtil.encode({
          id: lastId,
          createdAt: new Date(lastCreatedAt).toISOString(),
        });
      } else {
        // Fallback an toàn nếu source không có createdAt (như trong các mock unit tests)
        nextCursor = lastId ?? null;
      }
    }

    return {
      productIds,
      hasMore,
      nextCursor,
    };
  }

  /**
   * 2. PHÂN TRANG THEO SỐ TRANG (Numbered Page Pagination)
   */
  async searchByPage(
    params: SearchProductsByPageParams,
  ): Promise<EsPageSearchResult> {
    const { page, limit, sort } = params;
    const query = this.buildBoolQuery(params);
    const sortClause = this.buildSortClause(sort);

    const response = await this.esService.client.search<ProductIndexDocument>({
      index: this.indexName,
      query,
      sort: sortClause,
      from: (page - 1) * limit,
      size: limit,
      _source: false,
    });

    const total =
      typeof response.hits.total === 'number'
        ? response.hits.total
        : (response.hits.total?.value ?? 0);

    const productIds: string[] = (response.hits.hits ?? [])
      .map((h) => h._id)
      .filter((id): id is string => typeof id === 'string');

    return { productIds, total };
  }

  /**
   * Đếm số lượng sản phẩm khớp bộ lọc cho từng danh mục con (kể cả cây con bên dưới)
   * bằng Elasticsearch `filters` aggregation theo `categoryPath` để đồng bộ với search list.
   */
  async getCategoryCounts(
    children: ReadonlyArray<{ id: string; name: string; path: string }>,
    filters: Omit<ProductSearchFilters, 'categoryPath'>,
  ): Promise<CategoryProductCount[]> {
    if (children.length === 0) return [];

    const query = this.buildBoolQuery(filters);
    const filterMap = Object.fromEntries(
      children.map((child) => [
        child.id,
        { prefix: { categoryPath: child.path } },
      ]),
    );

    const response = await this.esService.client.search<ProductIndexDocument>({
      index: this.indexName,
      size: 0,
      query,
      aggs: {
        byCategory: {
          filters: {
            filters: filterMap,
          },
        },
      },
    });

    const buckets = (
      response.aggregations?.byCategory as
        { buckets?: Record<string, { doc_count?: number }> } | undefined
    )?.buckets;

    return children.map((child) => ({
      categoryId: child.id,
      name: child.name,
      count: Number(buckets?.[child.id]?.doc_count ?? 0),
    }));
  }

  /**
   * 3. GỢI Ý CHUẨN SHOPEE (Autocomplete qua Edge N-Gram và Category Facets)
   */
  async suggest(query: string, limit = 4): Promise<ProductSuggestResult> {
    const text = query.trim();
    if (!text) {
      return { query: '', categories: [], products: [] };
    }

    const response = await this.esService.client.search<ProductIndexDocument>({
      index: this.indexName,
      query: {
        bool: {
          must: [
            {
              match: {
                'name.edge_ngram': {
                  query: text,
                  operator: 'and',
                },
              },
            },
          ],
          filter: [{ term: { status: ProductStatus.PUBLISHED } }],
        },
      },
      aggs: {
        suggestedCategories: {
          terms: {
            field: 'categoryId',
            size: 3,
          },
          aggs: {
            categoryName: {
              terms: {
                field: 'categoryName.keyword',
                size: 1,
              },
            },
          },
        },
      },
      size: limit,
      _source: ['id', 'name', 'slug', 'thumbnail', 'minPrice'],
    });

    const products: ProductSuggestionItem[] = (response.hits.hits ?? [])
      .map((h) => h._source)
      .filter((doc): doc is ProductIndexDocument => Boolean(doc))
      .map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        thumbnail: p.thumbnail,
        minPrice: p.minPrice,
      }));

    const rawBuckets =
      (
        response.aggregations
          ?.suggestedCategories as estypes.AggregationsStringTermsAggregate
      )?.buckets ?? [];

    const categories: CategorySuggestionItem[] = Array.isArray(rawBuckets)
      ? rawBuckets.map((b) => {
          const subAgg = (b as Record<string, unknown>).categoryName as
            estypes.AggregationsStringTermsAggregate | undefined;
          const subBuckets = subAgg?.buckets;
          const categoryName =
            Array.isArray(subBuckets) && subBuckets.length > 0
              ? String(subBuckets[0].key)
              : String(b.key);
          return {
            id: String(b.key),
            name: categoryName,
            count: Number(b.doc_count),
          };
        })
      : [];

    return { query: text, categories, products };
  }

  /**
   * 4. ĐỒNG BỘ DOCUMENT VÀO ELASTICSEARCH
   */
  async upsertProduct(doc: ProductIndexDocument): Promise<void> {
    await this.esService.client.index({
      index: this.indexName,
      id: doc.id,
      document: doc,
    });
  }

  async removeProduct(id: string): Promise<void> {
    await this.esService.client.delete(
      {
        index: this.indexName,
        id,
      },
      { ignore: [404] },
    );
  }

  /**
   * Đồng bộ hàng loạt Document vào Elasticsearch qua _bulk API với External Versioning
   * Ngăn chặn hoàn toàn race condition và xung đột thứ tự cập nhật
   */
  async bulkUpsertProducts(
    docs: ProductIndexDocument[],
    removeIds: string[] = [],
  ): Promise<{
    indexed: number;
    removed: number;
    conflicts: number;
    errors: string[];
  }> {
    if (docs.length === 0 && removeIds.length === 0) {
      return { indexed: 0, removed: 0, conflicts: 0, errors: [] };
    }

    const operations: Array<Record<string, unknown>> = [];

    // 1. Thao tác Index/Update cho các sản phẩm PUBLISHED kèm External Versioning
    for (const doc of docs) {
      const version = new Date(doc.updatedAt).getTime();
      operations.push({
        index: {
          _index: this.indexName,
          _id: doc.id,
          version,
          version_type: 'external_gte',
        },
      });
      operations.push(doc as unknown as Record<string, unknown>);
    }

    // 2. Thao tác Delete cho các sản phẩm bị xóa hoặc chưa published
    for (const id of removeIds) {
      operations.push({
        delete: {
          _index: this.indexName,
          _id: id,
        },
      });
    }

    const response = await this.esService.client.bulk({
      refresh: false,
      operations,
    });

    const errors: string[] = [];
    let indexed = 0;
    let removed = 0;
    let conflicts = 0;

    if (response.errors) {
      for (const item of response.items) {
        const action = item.index || item.delete || item.update;
        if (!action) continue;

        if (action.error) {
          // Mã 409 là Version Conflict (tài liệu trên ES đã mới hơn) -> Đây là hành vi đúng, bỏ qua an toàn
          if (action.status === 409) {
            conflicts++;
          } else {
            errors.push(
              `Doc ${action._id} (${action.status}): ${action.error.reason}`,
            );
          }
        } else {
          if (item.index) indexed++;
          if (item.delete) removed++;
        }
      }

      if (errors.length > 0) {
        this.logger.warn(
          `Elasticsearch bulk operation finished with ${errors.length} unrecoverable errors (conflicts ignored: ${conflicts})`,
        );
      }
    } else {
      indexed = docs.length;
      removed = removeIds.length;
    }

    return { indexed, removed, conflicts, errors };
  }

  // === Private Query Builders ===

  private buildBoolQuery(
    filters: ProductSearchFilters,
  ): estypes.QueryDslQueryContainer {
    const {
      search,
      categoryPath,
      minPrice,
      maxPrice,
      inStock,
      onSale,
      minRating,
    } = filters;

    const filterClauses: estypes.QueryDslQueryContainer[] = [
      { term: { status: ProductStatus.PUBLISHED } },
    ];

    if (categoryPath) {
      filterClauses.push({ prefix: { categoryPath } });
    }
    if (inStock) {
      filterClauses.push({ term: { inStock: true } });
    }
    if (onSale) {
      filterClauses.push({ term: { onSale: true } });
    }
    if (minRating !== undefined) {
      filterClauses.push({ range: { ratingAvg: { gte: minRating } } });
    }
    if (minPrice !== undefined || maxPrice !== undefined) {
      const range: estypes.QueryDslNumberRangeQuery = {};
      if (minPrice !== undefined) range.gte = minPrice;
      if (maxPrice !== undefined) range.lte = maxPrice;
      filterClauses.push({ range: { skuPrices: range } });
    }

    const trimmedSearch = search?.trim();
    if (!trimmedSearch) {
      return {
        bool: {
          must: [{ match_all: {} }],
          filter: filterClauses,
        },
      };
    }

    return {
      bool: {
        must: [
          {
            multi_match: {
              query: trimmedSearch,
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
                query: trimmedSearch,
                boost: 3,
              },
            },
          },
        ],
        filter: filterClauses,
      },
    };
  }

  private buildSortClause(sort: ProductSort): estypes.Sort {
    switch (sort) {
      case 'price_asc':
        return [
          { minPrice: { order: 'asc', missing: '_last' } },
          { id: { order: 'asc' } },
        ];
      case 'price_desc':
        return [
          { minPrice: { order: 'desc', missing: '_last' } },
          { id: { order: 'desc' } },
        ];
      case 'rating_desc':
        return [
          { ratingAvg: { order: 'desc' } },
          { reviewCount: { order: 'desc' } },
          { id: { order: 'desc' } },
        ];
      case 'newest':
        return [{ createdAt: { order: 'desc' } }, { id: { order: 'desc' } }];
      case 'relevance':
      default:
        return [{ _score: { order: 'desc' } }, { id: { order: 'desc' } }];
    }
  }
}
