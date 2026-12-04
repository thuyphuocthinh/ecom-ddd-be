import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject, Logger, Optional } from '@nestjs/common';
import type {
  CategoryProductCount,
  ICategoryRepository,
  IProductRepository,
} from '../../domain/index.js';
import { ElasticsearchCatalogService } from '../../infrastructure/elasticsearch/elasticsearch-catalog.service.js';
import { GetProductFacetsQuery } from './get-product-facets.query.js';

@QueryHandler(GetProductFacetsQuery)
export class GetProductFacetsHandler implements IQueryHandler<
  GetProductFacetsQuery,
  CategoryProductCount[]
> {
  private readonly logger = new Logger(GetProductFacetsHandler.name);

  constructor(
    @Inject('IProductRepository')
    private readonly productRepo: IProductRepository,
    @Optional()
    @Inject('ICategoryRepository')
    private readonly categoryRepo?: ICategoryRepository,
    @Optional()
    private readonly esCatalogService?: ElasticsearchCatalogService,
  ) {}

  async execute({
    parentId,
    filters,
  }: GetProductFacetsQuery): Promise<CategoryProductCount[]> {
    const normalizedFilters = {
      ...filters,
      search: filters.search?.trim() || undefined,
    };

    if (this.esCatalogService && this.categoryRepo) {
      try {
        const children = await this.categoryRepo.findByParentId(parentId);
        if (children.length === 0) return [];
        const sorted = [...children].sort(
          (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
        );
        return await this.esCatalogService.getCategoryCounts(
          sorted.map((c) => ({ id: c.id, name: c.name, path: c.path })),
          normalizedFilters,
        );
      } catch (error) {
        this.logger.warn(
          `Elasticsearch facets failed, falling back to PostgreSQL: ${(error as Error).message}`,
        );
      }
    }

    // A parent that does not exist has no children: an empty list, as for an unknown category in
    // the product list
    return this.productRepo.countByChildCategory(parentId, normalizedFilters);
  }
}
