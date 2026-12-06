import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SyncProductsToEsHandler } from './sync-products-to-es.handler.js';
import { SyncProductsToEsCommand } from './sync-products-to-es.command.js';
import { ProductStatus } from '../../domain/entities/product.entity.js';

describe('SyncProductsToEsHandler', () => {
  let mockPrisma: any;
  let mockEsCatalogService: any;
  let handler: SyncProductsToEsHandler;

  beforeEach(() => {
    mockPrisma = {
      product: {
        findMany: vi.fn(),
      },
    };
    mockEsCatalogService = {
      bulkUpsertProducts: vi.fn().mockResolvedValue({
        indexed: 1,
        removed: 0,
        conflicts: 0,
        errors: [],
      }),
    };
    handler = new SyncProductsToEsHandler(mockPrisma, mockEsCatalogService);
  });

  it('does nothing when productIds is empty or contains only falsy values', async () => {
    await handler.execute(new SyncProductsToEsCommand([]));
    await handler.execute(new SyncProductsToEsCommand(['', '   ']));

    expect(mockPrisma.product.findMany).not.toHaveBeenCalled();
    expect(mockEsCatalogService.bulkUpsertProducts).not.toHaveBeenCalled();
  });

  it('deduplicates productIds before querying database', async () => {
    mockPrisma.product.findMany.mockResolvedValue([]);

    await handler.execute(
      new SyncProductsToEsCommand(['prod_1', 'prod_1', 'prod_2', 'prod_1']),
    );

    expect(mockPrisma.product.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['prod_1', 'prod_2'] } },
      include: {
        category: true,
        skus: {
          include: {
            stock: true,
          },
        },
      },
    });
  });

  it('routes PUBLISHED products to docsToIndex with correct denormalization', async () => {
    const dbProduct = {
      id: 'prod_pub',
      name: 'iPhone 15 Pro',
      description: 'Flagship phone',
      slug: 'iphone-15-pro',
      thumbnail: 'https://cdn.example.com/thumb.jpg',
      status: ProductStatus.PUBLISHED,
      categoryId: 'cat_phones',
      category: {
        path: 'electronics/phones',
        name: 'Smartphones',
      },
      minPrice: '25000000',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-02T10:00:00.000Z'),
      skus: [
        {
          id: 'sku_1',
          price: '25000000',
          compareAtPrice: '28000000',
          stock: { onHand: 10 },
        },
        {
          id: 'sku_2',
          price: '27000000',
          compareAtPrice: null,
          stock: { onHand: 0 },
        },
      ],
    };

    mockPrisma.product.findMany.mockResolvedValue([dbProduct]);

    await handler.execute(new SyncProductsToEsCommand(['prod_pub']));

    expect(mockEsCatalogService.bulkUpsertProducts).toHaveBeenCalledWith(
      [
        {
          id: 'prod_pub',
          name: 'iPhone 15 Pro',
          description: 'Flagship phone',
          slug: 'iphone-15-pro',
          thumbnail: 'https://cdn.example.com/thumb.jpg',
          status: ProductStatus.PUBLISHED,
          categoryId: 'cat_phones',
          categoryPath: 'electronics/phones',
          categoryName: 'Smartphones',
          minPrice: 25000000,
          skuPrices: [25000000, 27000000],
          inStock: true,
          onSale: true,
          ratingAvg: 0,
          reviewCount: 0,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-02T10:00:00.000Z',
        },
      ],
      [],
    );
  });

  it('derives minPrice from SKUs when Product.minPrice in Postgres is null', async () => {
    const dbProduct = {
      id: 'prod_seed',
      name: 'Seeded Phone',
      description: null,
      slug: 'seeded-phone',
      thumbnail: null,
      status: ProductStatus.PUBLISHED,
      categoryId: 'cat_phones',
      category: { path: '/1/', name: 'Phones' },
      minPrice: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-02T10:00:00.000Z'),
      skus: [
        {
          id: 's1',
          price: '500000',
          compareAtPrice: null,
          stock: { onHand: 1 },
        },
        {
          id: 's2',
          price: '300000',
          compareAtPrice: null,
          stock: { onHand: 0 },
        },
      ],
    };

    mockPrisma.product.findMany.mockResolvedValue([dbProduct]);

    await handler.execute(new SyncProductsToEsCommand(['prod_seed']));

    expect(mockEsCatalogService.bulkUpsertProducts).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          id: 'prod_seed',
          minPrice: 300000,
          skuPrices: [500000, 300000],
        }),
      ],
      [],
    );
  });

  it('routes UNPUBLISHED products and deleted/missing IDs to removeIds', async () => {
    const draftProduct = {
      id: 'prod_draft',
      name: 'Draft SPU',
      status: ProductStatus.DRAFT,
      skus: [],
      category: { path: 'root', name: 'Root' },
      minPrice: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // 'prod_deleted' is in command, but NOT returned from DB
    mockPrisma.product.findMany.mockResolvedValue([draftProduct]);

    await handler.execute(
      new SyncProductsToEsCommand(['prod_draft', 'prod_deleted']),
    );

    expect(mockEsCatalogService.bulkUpsertProducts).toHaveBeenCalledWith(
      [],
      expect.arrayContaining(['prod_draft', 'prod_deleted']),
    );
  });

  it('rethrows exception when Elasticsearch service throws to allow queue retry', async () => {
    mockPrisma.product.findMany.mockResolvedValue([]);
    mockEsCatalogService.bulkUpsertProducts.mockRejectedValue(
      new Error('Elasticsearch cluster unreachable'),
    );

    await expect(
      handler.execute(new SyncProductsToEsCommand(['prod_fail'])),
    ).rejects.toThrow('Elasticsearch cluster unreachable');
  });
});
