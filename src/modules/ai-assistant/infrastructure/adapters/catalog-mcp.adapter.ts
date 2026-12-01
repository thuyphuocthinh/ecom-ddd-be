import { Injectable, Optional } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import {
  GetCategoriesQuery,
  GetProductFacetsQuery,
  GetPublishedProductByIdQuery,
  SearchProductsQuery,
  SuggestProductsQuery,
  type ProductSearchResult,
  type PublishedProductView,
} from '../../../catalog/application/index.js';
import type {
  Category,
  CategoryProductCount,
  Product,
  ProductSuggestResult,
} from '../../../catalog/domain/index.js';
import { StockAvailabilityService } from '../../../inventory/application/index.js';
import type {
  ICatalogToolPort,
  McpCategoryView,
  McpProductDetailView,
  McpProductSummaryView,
  McpSearchProductsInput,
  McpSearchProductsResult,
} from '../../application/ports/catalog-tool.port.js';
import { sanitizeProductDescription } from '../../domain/services/product-description.util.js';

@Injectable()
export class CatalogMcpAdapter implements ICatalogToolPort {
  constructor(
    private readonly queryBus: QueryBus,
    @Optional()
    private readonly stockAvailability?: StockAvailabilityService,
  ) {}

  async searchProducts(
    input: McpSearchProductsInput,
  ): Promise<McpSearchProductsResult> {
    const result = await this.queryBus.execute<
      SearchProductsQuery,
      ProductSearchResult
    >(new SearchProductsQuery(input));

    return {
      items: result.data.map((p) =>
        this.mapProductSummary(p, result.inStockSkuIds),
      ),
      meta: result.meta,
    };
  }

  suggestProducts(query: string, limit: number): Promise<ProductSuggestResult> {
    return this.queryBus.execute<SuggestProductsQuery, ProductSuggestResult>(
      new SuggestProductsQuery(query, limit),
    );
  }

  async getProductDetail(idOrSlug: string): Promise<McpProductDetailView> {
    const view = await this.queryBus.execute<
      GetPublishedProductByIdQuery,
      PublishedProductView
    >(new GetPublishedProductByIdQuery(idOrSlug));

    const availableBySku = await this.safeReadSkuAvailability(
      view.product.skus.map((sku) => sku.id),
    );

    return {
      ...this.mapProductSummary(
        view.product,
        view.inStockSkuIds,
        availableBySku,
      ),
      description: sanitizeProductDescription(view.product.description),
    };
  }

  async getCategories(parentId?: string): Promise<McpCategoryView[]> {
    const categories = await this.queryBus.execute<
      GetCategoriesQuery,
      Category[]
    >(new GetCategoriesQuery(parentId));

    return categories.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      parentId: c.parentId,
    }));
  }

  getProductFacets(
    parentId: string | null,
    filters: { search?: string; inStock?: boolean; onSale?: boolean },
  ): Promise<CategoryProductCount[]> {
    return this.queryBus.execute<GetProductFacetsQuery, CategoryProductCount[]>(
      new GetProductFacetsQuery(parentId, filters),
    );
  }

  private async safeReadSkuAvailability(
    skuIds: string[],
  ): Promise<Map<string, number> | undefined> {
    if (!this.stockAvailability || skuIds.length === 0) return undefined;
    try {
      return await this.stockAvailability.getAvailable(skuIds);
    } catch {
      return undefined;
    }
  }

  private mapProductSummary(
    product: Product,
    inStockSkuIds: Set<string>,
    availableBySku?: Map<string, number>,
  ): McpProductSummaryView {
    const skus = product.skus.map((sku) => {
      const availableQty = availableBySku?.get(sku.id);
      return {
        id: sku.id,
        skuCode: sku.skuCode,
        price: sku.price.amount,
        compareAtPrice: sku.compareAtPrice ? sku.compareAtPrice.amount : null,
        attributes: sku.attributes.toPlainObject(),
        inStock: inStockSkuIds.has(sku.id),
        ...(availableQty !== undefined ? { availableQty } : {}),
      };
    });

    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      categoryName: product.categoryName,
      thumbnailUrl: product.thumbnail ?? product.images?.[0] ?? null,
      minPrice: product.minPrice,
      onSale: product.onSale,
      discountPercent: product.discountPercent,
      inStock: skus.some((sku) => sku.inStock),
      skus,
    };
  }
}
