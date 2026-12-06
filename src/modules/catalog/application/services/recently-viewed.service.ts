import { Inject, Injectable } from '@nestjs/common';
import {
  RECENTLY_VIEWED_STORE,
  type IProductRepository,
  type IRecentlyViewedStore,
  type Product,
} from '../../domain/index.js';

export interface RecentlyViewedProductsResult {
  products: Product[];
  inStockSkuIds: Set<string>;
}

@Injectable()
export class RecentlyViewedService {
  constructor(
    @Inject(RECENTLY_VIEWED_STORE)
    private readonly store: IRecentlyViewedStore,
    @Inject('IProductRepository')
    private readonly productRepo: IProductRepository,
  ) {}

  async record(userId: string, productId: string): Promise<void> {
    const normalizedId = productId.trim();
    if (!normalizedId) return;
    await this.store.record(userId, normalizedId);
  }

  async sync(userId: string, productIds: readonly string[]): Promise<void> {
    const normalizedIds = productIds.map((id) => id.trim()).filter(Boolean);
    if (normalizedIds.length === 0) return;
    await this.store.sync(userId, normalizedIds);
  }

  async listProducts(
    userId: string,
    limit: number,
  ): Promise<RecentlyViewedProductsResult> {
    const ids = await this.store.listIds(userId, limit);
    if (ids.length === 0) {
      return { products: [], inStockSkuIds: new Set() };
    }

    const products = await this.productRepo.findPublishedByIds(ids);
    if (products.length === 0) {
      return { products: [], inStockSkuIds: new Set() };
    }

    const inStockSkuIds = await this.productRepo.findInStockSkuIds(
      products.flatMap((product) => product.skus.map((sku) => sku.id)),
    );

    return { products, inStockSkuIds };
  }

  async clear(userId: string): Promise<void> {
    await this.store.clear(userId);
  }
}
