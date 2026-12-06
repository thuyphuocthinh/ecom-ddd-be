import type { ProductStatus } from '../entities/product.entity.js';

/** Cấu trúc Document lưu trữ trong Index 'products' */
export interface ProductIndexDocument {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly slug: string | null;
  readonly thumbnail: string | null;
  readonly status: ProductStatus;
  readonly categoryId: string;
  readonly categoryPath: string;
  readonly categoryName: string;
  readonly minPrice: number | null;
  readonly skuPrices: readonly number[];
  readonly inStock: boolean;
  readonly onSale: boolean;
  readonly ratingAvg: number;
  readonly reviewCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ProductIndexSource {
  id: string;
  name: string;
  description: string | null;
  slug: string | null;
  thumbnail: string | null;
  status: string;
  categoryId: string;
  minPrice: unknown;
  ratingAvg?: unknown;
  reviewCount?: number;
  createdAt: Date;
  updatedAt: Date;
  category: { path: string; name: string };
  skus: Array<{
    price?: unknown;
    compareAtPrice: unknown;
    stock?: { onHand: number } | null;
    stocks?: Array<{ onHand: number }>;
  }>;
}

/** Chuyển bản ghi Product (kèm category và skus/stock) thành document để index lên Elasticsearch. */
export function toProductIndexDocument(
  product: ProductIndexSource,
): ProductIndexDocument {
  const skuPrices = product.skus
    .map((sku) =>
      sku.price !== undefined && sku.price !== null ? Number(sku.price) : NaN,
    )
    .filter((price) => Number.isFinite(price));

  const minPrice =
    product.minPrice !== null && product.minPrice !== undefined
      ? Number(product.minPrice)
      : skuPrices.length > 0
        ? Math.min(...skuPrices)
        : null;

  const inStock = product.skus.some(
    (sku) =>
      (sku.stock?.onHand ?? 0) > 0 ||
      (sku.stocks?.some((s) => s.onHand > 0) ?? false),
  );
  const onSale = product.skus.some((sku) => sku.compareAtPrice !== null);

  return {
    id: product.id,
    name: product.name,
    description: product.description,
    slug: product.slug,
    thumbnail: product.thumbnail,
    status: product.status as ProductStatus,
    categoryId: product.categoryId,
    categoryPath: product.category.path,
    categoryName: product.category.name,
    minPrice,
    skuPrices,
    inStock,
    onSale,
    ratingAvg: Number(product.ratingAvg ?? 0),
    reviewCount: Number(product.reviewCount ?? 0),
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
}

/** Kết quả tìm kiếm theo Cursor từ Elasticsearch */
export interface EsCursorSearchResult {
  readonly productIds: readonly string[];
  readonly hasMore: boolean;
  readonly nextCursor: string | null;
}

/** Kết quả tìm kiếm theo Page từ Elasticsearch */
export interface EsPageSearchResult {
  readonly productIds: readonly string[];
  readonly total: number;
}

/** Dữ liệu hiển thị của gợi ý sản phẩm (Shopee style) */
export interface ProductSuggestionItem {
  readonly id: string;
  readonly name: string;
  readonly slug: string | null;
  readonly thumbnail: string | null;
  readonly minPrice: number | null;
}

/** Danh mục gợi ý đi kèm số lượng sản phẩm khớp */
export interface CategorySuggestionItem {
  readonly id: string;
  readonly name: string;
  readonly count: number;
}

/** Kết quả tổng hợp trả về cho API Shopee Autocomplete */
export interface ProductSuggestResult {
  readonly query: string;
  readonly categories: readonly CategorySuggestionItem[];
  readonly products: readonly ProductSuggestionItem[];
}
