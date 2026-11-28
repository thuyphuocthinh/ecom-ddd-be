export const CATALOG_TOOL_PORT = Symbol('CATALOG_TOOL_PORT');

export interface McpProductSkuView {
  id: string;
  skuCode: string;
  price: number;
  compareAtPrice: number | null;
  attributes: Record<string, string>;
  inStock: boolean;
}

export interface McpProductSummaryView {
  id: string;
  name: string;
  slug: string | null;
  categoryName: string | null;
  thumbnailUrl: string | null;
  minPrice: number | null;
  onSale: boolean;
  discountPercent: number;
  inStock: boolean;
  skus: McpProductSkuView[];
}

export interface McpSearchProductsInput {
  search?: string;
  categoryId?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  onSale?: boolean;
  sort: 'newest' | 'price_asc' | 'price_desc' | 'relevance';
  page: number;
  limit: number;
}

export interface McpSearchProductsResult {
  items: McpProductSummaryView[];
  meta: unknown;
}

export interface McpCategoryView {
  id: string;
  name: string;
  slug: string | null;
  parentId: string | null;
}

export interface ICatalogToolPort {
  searchProducts(
    input: McpSearchProductsInput,
  ): Promise<McpSearchProductsResult>;
  suggestProducts(query: string, limit: number): Promise<unknown>;
  getProductDetail(idOrSlug: string): Promise<McpProductSummaryView>;
  getCategories(parentId?: string): Promise<McpCategoryView[]>;
  getProductFacets(
    parentId: string | null,
    filters: { search?: string; inStock?: boolean; onSale?: boolean },
  ): Promise<unknown>;
}
