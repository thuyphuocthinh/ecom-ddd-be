import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  EVENT_BUS,
  type IEventBus,
  type IntegrationEvent,
} from '@/core/index.js';
import { PrismaService } from '@/core/infrastructure/database/prisma.service.js';
import { ElasticsearchCatalogService } from '../../infrastructure/elasticsearch/elasticsearch-catalog.service.js';
import {
  PRODUCT_SEARCH_SYNC_CONSUMER,
  PRODUCT_EVENTS_PATTERN,
  PRODUCT_DELETED,
} from '../../domain/events/product-events.js';
import { ProductStatus } from '../../domain/entities/product.entity.js';
import type { ProductIndexDocument } from '../../domain/types/product-index.types.js';

@Injectable()
export class ProductSearchSyncListener implements OnModuleInit {
  private readonly logger = new Logger(ProductSearchSyncListener.name);

  constructor(
    @Inject(EVENT_BUS) private readonly bus: IEventBus,
    private readonly prisma: PrismaService,
    private readonly esCatalogService: ElasticsearchCatalogService,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe(
      {
        name: PRODUCT_SEARCH_SYNC_CONSUMER,
        pattern: PRODUCT_EVENTS_PATTERN,
      },
      (event) => this.handle(event),
    );
  }

  async handle(event: IntegrationEvent): Promise<void> {
    const productId = this.resolveProductId(event);
    if (!productId) {
      return;
    }

    try {
      if (event.name === PRODUCT_DELETED) {
        await this.esCatalogService.removeProduct(productId);
        this.logger.debug(`Product ${productId} removed from Elasticsearch`);
        return;
      }

      const product = await this.prisma.product.findUnique({
        where: { id: productId },
        include: {
          category: true,
          skus: {
            include: {
              stock: true,
            },
          },
        },
      });

      // If product no longer exists or is not PUBLISHED, remove from index
      if (!product || product.status !== ProductStatus.PUBLISHED) {
        await this.esCatalogService.removeProduct(productId);
        this.logger.debug(
          `Product ${productId} is not published; removed from Elasticsearch`,
        );
        return;
      }

      const inStock = product.skus.some((sku) => {
        const legacySku = sku as typeof sku & {
          stocks?: Array<{ onHand: number }>;
        };
        return (
          (sku.stock?.onHand ?? 0) > 0 ||
          (legacySku.stocks?.some((s) => s.onHand > 0) ?? false)
        );
      });
      const onSale = product.skus.some((sku) => sku.compareAtPrice !== null);
      const minPrice =
        product.minPrice !== null ? Number(product.minPrice) : null;

      const doc: ProductIndexDocument = {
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
        inStock,
        onSale,
        createdAt: product.createdAt.toISOString(),
        updatedAt: product.updatedAt.toISOString(),
      };

      await this.esCatalogService.upsertProduct(doc);
      this.logger.debug(`Product ${productId} synced to Elasticsearch`);
    } catch (error) {
      this.logger.error(
        `Failed to sync product ${productId} to Elasticsearch: ${(error as Error).message}`,
      );
      throw error;
    }
  }

  private resolveProductId(event: IntegrationEvent): string | null {
    if (event.data && typeof event.data === 'object') {
      const data = event.data as Record<string, unknown>;
      if (typeof data.productId === 'string' && data.productId.trim() !== '') {
        return data.productId.trim();
      }
    }
    if (typeof event.id === 'string' && event.id.trim() !== '') {
      return event.id.trim();
    }
    return null;
  }
}
