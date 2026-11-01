import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Logger } from '@nestjs/common';
import { SuggestProductsQuery } from './suggest-products.query.js';
import { ElasticsearchCatalogService } from '../../infrastructure/elasticsearch/elasticsearch-catalog.service.js';
import type { ProductSuggestResult } from '../../domain/types/product-index.types.js';

@QueryHandler(SuggestProductsQuery)
export class SuggestProductsHandler implements IQueryHandler<
  SuggestProductsQuery,
  ProductSuggestResult
> {
  private readonly logger = new Logger(SuggestProductsHandler.name);

  constructor(private readonly esCatalogService: ElasticsearchCatalogService) {}

  async execute({
    query,
    limit,
  }: SuggestProductsQuery): Promise<ProductSuggestResult> {
    const text = query?.trim() ?? '';
    if (!text) {
      return { query: '', categories: [], products: [] };
    }

    try {
      return await this.esCatalogService.suggest(text, limit);
    } catch (error) {
      this.logger.error(
        `Suggest error for query "${text}": ${(error as Error).message}`,
      );
      return { query: text, categories: [], products: [] };
    }
  }
}
