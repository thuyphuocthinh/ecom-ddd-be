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
  readonly inStock: boolean;
  readonly onSale: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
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
