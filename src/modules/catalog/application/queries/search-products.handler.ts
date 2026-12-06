import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject, Logger, Optional } from '@nestjs/common';
import {
  CatalogErrorCodes,
  toNumberedPage,
  type NumberedPageMeta,
  type CursorPageMeta,
} from '@/core/index.js';
import {
  CatalogDomainException,
  MAX_RESULT_WINDOW,
  PRODUCT_SORTS,
  hasReadableNextPage,
  type ICategoryRepository,
  type IProductRepository,
  type Product,
  type ProductSearchFilters,
} from '../../domain/index.js';
import { SearchProductsQuery } from './search-products.query.js';
import { ElasticsearchCatalogService } from '../../infrastructure/elasticsearch/elasticsearch-catalog.service.js';

/** One page of the public list, and which of its SKUs are in stock. */
export interface ProductSearchResult {
  data: Product[];
  /** `hasMore` and `nextCursor` when read by cursor; the position and the total when read by page. */
  meta: CursorPageMeta | NumberedPageMeta;
  /** The SKUs of `data` that are in stock now (read from the database, never from a cache). */
  inStockSkuIds: Set<string>;
}

const refuse = (reason: string): never => {
  throw new CatalogDomainException(
    CatalogErrorCodes.INVALID_SEARCH_REQUEST,
    reason,
  );
};

@QueryHandler(SearchProductsQuery)
export class SearchProductsHandler implements IQueryHandler<
  SearchProductsQuery,
  ProductSearchResult
> {
  private readonly logger = new Logger(SearchProductsHandler.name);

  constructor(
    @Inject('IProductRepository')
    private readonly productRepo: IProductRepository,
    @Inject('ICategoryRepository')
    private readonly categoryRepo: ICategoryRepository,
    @Optional()
    private readonly esCatalogService?: ElasticsearchCatalogService,
  ) {}

  async execute({
    options,
  }: SearchProductsQuery): Promise<ProductSearchResult> {
    const { limit, page, cursor, sort } = options;
    const search = options.search?.trim() || undefined;

    if (options.ids !== undefined && options.ids.length > 0) {
      const uniqueIds = [
        ...new Set(options.ids.map((id) => id.trim()).filter(Boolean)),
      ];
      if (uniqueIds.length > 20) {
        refuse('At most 20 product IDs can be requested at once');
      }
      const published = await this.productRepo.findPublishedByIds(uniqueIds);
      const sliced = published.slice(0, limit);
      const inStockSkuIds = await this.productRepo.findInStockSkuIds(
        sliced.flatMap((product) => product.skus.map((sku) => sku.id)),
      );
      return {
        data: sliced,
        meta:
          page !== undefined
            ? toNumberedPage(sliced, {
                page,
                limit,
                total: published.length,
                totalCapped: false,
              }).meta
            : { hasMore: published.length > sliced.length, nextCursor: null },
        inStockSkuIds,
      };
    }

    // The options that cannot go together are refused here, whoever the caller is
    if (!PRODUCT_SORTS.includes(sort)) refuse('Unknown sort');
    if (page !== undefined && cursor !== undefined) {
      refuse('Use either page or cursor, not both');
    }
    if (cursor !== undefined && sort !== 'newest') {
      refuse('cursor can only be used with sort=newest; use page');
    }
    if (sort === 'relevance' && !search) {
      refuse('sort=relevance needs a search');
    }
    if (page !== undefined && page * limit > MAX_RESULT_WINDOW) {
      refuse(`Only the first ${MAX_RESULT_WINDOW} results can be read`);
    }

    // A category filter covers the whole branch below the category, so its path is looked up first
    let categoryPath: string | undefined;
    if (options.categoryId) {
      const category = await this.categoryRepo.findById(options.categoryId);
      if (!category) {
        return {
          data: [],
          meta:
            page !== undefined
              ? toNumberedPage([], {
                  page,
                  limit,
                  total: 0,
                  totalCapped: false,
                }).meta
              : { hasMore: false, nextCursor: null },
          inStockSkuIds: new Set(),
        };
      }
      categoryPath = category.path;
    }

    const filters: ProductSearchFilters = {
      categoryPath,
      search,
      minPrice: options.minPrice,
      maxPrice: options.maxPrice,
      inStock: options.inStock,
      onSale: options.onSale,
      minRating: options.minRating,
    };

    let found: {
      data: Product[];
      meta: CursorPageMeta | NumberedPageMeta;
    };

    if (page !== undefined) {
      if (this.esCatalogService) {
        try {
          const esResult = await this.esCatalogService.searchByPage({
            ...filters,
            limit,
            page,
            sort,
          });
          const products = await this.productRepo.findByIds([
            ...esResult.productIds,
          ]);
          const total = Math.min(esResult.total, MAX_RESULT_WINDOW);
          found = {
            data: products,
            meta: {
              page,
              limit,
              total,
              totalCapped: esResult.total > MAX_RESULT_WINDOW,
              hasMore: hasReadableNextPage(page, limit, esResult.total),
            },
          };
        } catch (error) {
          if (error instanceof CatalogDomainException) throw error;
          this.logger.warn(
            `Elasticsearch searchByPage failed, falling back to PostgreSQL: ${(error as Error).message}`,
          );
          found = await this.productRepo.searchByPage({
            ...filters,
            limit,
            page,
            sort,
          });
        }
      } else {
        found = await this.productRepo.searchByPage({
          ...filters,
          limit,
          page,
          sort,
        });
      }
    } else {
      if (this.esCatalogService) {
        try {
          const esResult = await this.esCatalogService.searchByCursor({
            ...filters,
            limit,
            cursor,
          });
          const products = await this.productRepo.findByIds([
            ...esResult.productIds,
          ]);
          found = {
            data: products,
            meta: {
              hasMore: esResult.hasMore,
              nextCursor: esResult.nextCursor,
            },
          };
        } catch (error) {
          if (error instanceof CatalogDomainException) throw error;
          this.logger.warn(
            `Elasticsearch searchByCursor failed, falling back to PostgreSQL: ${(error as Error).message}`,
          );
          found = await this.productRepo.searchByCursor({
            ...filters,
            limit,
            cursor,
          });
        }
      } else {
        found = await this.productRepo.searchByCursor({
          ...filters,
          limit,
          cursor,
        });
      }
    }

    const inStockSkuIds = await this.productRepo.findInStockSkuIds(
      found.data.flatMap((product) => product.skus.map((sku) => sku.id)),
    );
    return { data: found.data, meta: found.meta, inStockSkuIds };
  }
}
