import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Logger } from '@nestjs/common';
import { PrismaService } from '@/core/infrastructure/database/prisma.service.js';
import { ElasticsearchCatalogService } from '../../infrastructure/elasticsearch/elasticsearch-catalog.service.js';
import { ProductStatus } from '../../domain/entities/product.entity.js';
import type { ProductIndexDocument } from '../../domain/types/product-index.types.js';
import { SyncProductsToEsCommand } from './sync-products-to-es.command.js';

@CommandHandler(SyncProductsToEsCommand)
export class SyncProductsToEsHandler implements ICommandHandler<
  SyncProductsToEsCommand,
  void
> {
  private readonly logger = new Logger(SyncProductsToEsHandler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly esCatalogService: ElasticsearchCatalogService,
  ) {}

  async execute(command: SyncProductsToEsCommand): Promise<void> {
    const rawIds = command.productIds;
    if (!rawIds || rawIds.length === 0) return;

    // Deduplicate IDs & filter empty/whitespace
    const uniqueIds = Array.from(
      new Set(rawIds.map((id) => id?.trim()).filter(Boolean)),
    );
    if (uniqueIds.length === 0) return;

    // 1. Fresh DB Query: Lấy trạng thái mới nhất từ Postgres
    const products =
      (await this.prisma.product.findMany({
        where: { id: { in: uniqueIds } },
        include: {
          category: true,
          skus: {
            include: {
              stock: true,
            },
          },
        },
      })) ?? [];

    const foundIdSet = new Set(products.map((p) => p.id));
    const docsToIndex: ProductIndexDocument[] = [];
    const idsToRemove: string[] = [];

    // Các ID không còn tìm thấy trong DB -> cần xóa khỏi ES
    for (const id of uniqueIds) {
      if (!foundIdSet.has(id)) {
        idsToRemove.push(id);
      }
    }

    // 2. Denormalize & Phân loại PUBLISHED vs UNPUBLISHED
    for (const product of products) {
      if (product.status !== ProductStatus.PUBLISHED) {
        idsToRemove.push(product.id);
        continue;
      }

      const inStock = product.skus.some((sku) => (sku.stock?.onHand ?? 0) > 0);
      const onSale = product.skus.some((sku) => sku.compareAtPrice !== null);
      const minPrice =
        product.minPrice !== null ? Number(product.minPrice) : null;

      docsToIndex.push({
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
      });
    }

    // 3. Thực thi Bulk Request
    try {
      const result = await this.esCatalogService.bulkUpsertProducts(
        docsToIndex,
        idsToRemove,
      );

      this.logger.debug(
        `Synced ${result.indexed} docs to ES (removed: ${result.removed}, conflicts: ${result.conflicts}, errors: ${result.errors.length})`,
      );
    } catch (err: any) {
      // Khi cluster ES sập hoặc lỗi kết nối, ném exception để Job Queue kích hoạt retry với exponential delay
      this.logger.error(
        `Failed to bulk sync products to Elasticsearch: ${err.message}`,
        err.stack,
      );
      throw err;
    }
  }
}
