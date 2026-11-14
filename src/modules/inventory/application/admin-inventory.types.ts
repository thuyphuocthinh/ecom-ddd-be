import type { SkuCode } from '@/core/index.js';

/**
 * What the admin inventory service takes in and gives back. The DTO classes in `presentation/dtos`
 * `implements` these, so the application layer never has to import from the presentation layer.
 */

export enum InventoryStockFilter {
  LOW = 'LOW',
  OUT = 'OUT',
}

export interface AdminInventoryFilter {
  page?: number;
  limit?: number;
  status?: InventoryStockFilter;
  /** Matches the SKU code or the product name */
  q?: string;
}

export interface AdminStockAdjustment {
  /** The new physical stock on hand */
  totalStock: number;
}

export interface AdminInventoryItem {
  id: string;
  skuCode: SkuCode | string;
  productId: string;
  productName: string;
  productThumbnail?: string | null;
  totalStock: number;
  reserved: number;
  available: number;
  price: number;
}

export interface AdminInventoryStats {
  totalSkus: number;
  totalStock: number;
  lowStockCount: number;
  outOfStockCount: number;
}
