export const CATALOG_TOOL_PORT = Symbol('CATALOG_TOOL_PORT');

export interface McpProductSkuView {
  id: string;
  skuCode: string;
  price: number;
  compareAtPrice: number | null;
  attributes: Record<string, string>;
  inStock: boolean;
  /** Số lượng khả dụng thực tế (chỉ điền ở get_product_detail, undefined nếu kho tạm gián đoạn). */
  availableQty?: number;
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
  ratingAvg: number;
  reviewCount: number;
  inStock: boolean;
  skus: McpProductSkuView[];
}

export interface McpProductDetailView extends McpProductSummaryView {
  description: string | null;
}

export interface McpSearchProductsInput {
  search?: string;
  categoryId?: string;
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  inStock?: boolean;
  onSale?: boolean;
  sort: 'newest' | 'price_asc' | 'price_desc' | 'relevance' | 'rating_desc';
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

export interface McpProductReviewItemView {
  id: string;
  authorName: string;
  variantLabel: string | null;
  rating: number;
  comment: string | null;
  verifiedPurchase: true;
  createdAt: string;
}

export interface McpProductReviewsResult {
  summary: {
    ratingAvg: number;
    reviewCount: number;
    breakdown: { 1: number; 2: number; 3: number; 4: number; 5: number };
  };
  items: McpProductReviewItemView[];
  meta: {
    hasMore: boolean;
    nextCursor: string | null;
  };
}

export interface McpLocationView {
  code: string;
  name: string;
  fullName: string;
  type: string;
}

export interface ICatalogToolPort {
  searchProducts(
    input: McpSearchProductsInput,
  ): Promise<McpSearchProductsResult>;
  suggestProducts(query: string, limit: number): Promise<unknown>;
  getProductDetail(idOrSlug: string): Promise<McpProductDetailView>;
  getCategories(parentId?: string): Promise<McpCategoryView[]>;
  getProductFacets(
    parentId: string | null,
    filters: { search?: string; inStock?: boolean; onSale?: boolean },
  ): Promise<unknown>;
  getProductReviews(input: {
    productId: string;
    rating?: number;
    sort?: 'newest' | 'rating_desc' | 'rating_asc';
    cursor?: string;
    limit?: number;
  }): Promise<McpProductReviewsResult>;
  listProvinces(search?: string): Promise<McpLocationView[]>;
  listWards(provinceCode: string, search?: string): Promise<McpLocationView[]>;
}
