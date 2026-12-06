import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ProductSearchSyncListener } from './product-search-sync.listener.js';
import {
  PRODUCT_SEARCH_SYNC_CONSUMER,
  PRODUCT_EVENTS_PATTERN,
  PRODUCT_DELETED,
  PRODUCT_UPDATED,
} from '../../domain/events/product-events.js';
import { ProductStatus } from '../../domain/entities/product.entity.js';
import type { IEventBus, IntegrationEvent } from '@/core/index.js';
import type { ElasticsearchCatalogService } from '../../infrastructure/elasticsearch/elasticsearch-catalog.service.js';

describe('ProductSearchSyncListener', () => {
  let busMock: Partial<IEventBus>;
  let prismaMock: any;
  let esCatalogServiceMock: Partial<ElasticsearchCatalogService>;
  let listener: ProductSearchSyncListener;

  beforeEach(() => {
    busMock = {
      subscribe: vi.fn(),
    };
    prismaMock = {
      product: {
        findUnique: vi.fn(),
      },
    };
    esCatalogServiceMock = {
      upsertProduct: vi.fn(),
      removeProduct: vi.fn(),
    };

    listener = new ProductSearchSyncListener(
      busMock as IEventBus,
      prismaMock,
      esCatalogServiceMock as ElasticsearchCatalogService,
    );
  });

  it('subscribes to product events queue on module init', () => {
    listener.onModuleInit();
    expect(busMock.subscribe).toHaveBeenCalledWith(
      {
        name: PRODUCT_SEARCH_SYNC_CONSUMER,
        pattern: PRODUCT_EVENTS_PATTERN,
      },
      expect.any(Function),
    );
  });

  it('removes product when event is PRODUCT_DELETED', async () => {
    const event: IntegrationEvent = {
      id: 'e1',
      name: PRODUCT_DELETED,
      occurredAt: new Date(),
      data: { productId: 'p123' },
    };

    await listener.handle(event);

    expect(esCatalogServiceMock.removeProduct).toHaveBeenCalledWith('p123');
    expect(esCatalogServiceMock.upsertProduct).not.toHaveBeenCalled();
  });

  it('removes product if it does not exist in PostgreSQL', async () => {
    const event: IntegrationEvent = {
      id: 'e1',
      name: PRODUCT_UPDATED,
      occurredAt: new Date(),
      data: { productId: 'p123' },
    };
    prismaMock.product.findUnique.mockResolvedValue(null);

    await listener.handle(event);

    expect(esCatalogServiceMock.removeProduct).toHaveBeenCalledWith('p123');
  });

  it('removes product if status is DRAFT', async () => {
    const event: IntegrationEvent = {
      id: 'e1',
      name: PRODUCT_UPDATED,
      occurredAt: new Date(),
      data: { productId: 'p123' },
    };
    prismaMock.product.findUnique.mockResolvedValue({
      id: 'p123',
      status: ProductStatus.DRAFT,
      category: { path: '/1/', name: 'Cat' },
      skus: [],
    });

    await listener.handle(event);

    expect(esCatalogServiceMock.removeProduct).toHaveBeenCalledWith('p123');
  });

  it('indexes product when PUBLISHED with correct metadata', async () => {
    const now = new Date();
    const event: IntegrationEvent = {
      id: 'e1',
      name: PRODUCT_UPDATED,
      occurredAt: now,
      data: { productId: 'p123' },
    };
    prismaMock.product.findUnique.mockResolvedValue({
      id: 'p123',
      name: 'Áo thun nam',
      description: 'Mô tả chi tiết',
      slug: 'ao-thun-nam',
      thumbnail: 'thumb.jpg',
      status: ProductStatus.PUBLISHED,
      categoryId: 'c1',
      category: { path: '/1/', name: 'Thời trang nam' },
      minPrice: 150000,
      createdAt: now,
      updatedAt: now,
      skus: [
        {
          id: 's1',
          price: 150000,
          compareAtPrice: 200000,
          stocks: [{ onHand: 10 }],
        },
      ],
    });

    await listener.handle(event);

    expect(esCatalogServiceMock.upsertProduct).toHaveBeenCalledWith({
      id: 'p123',
      name: 'Áo thun nam',
      description: 'Mô tả chi tiết',
      slug: 'ao-thun-nam',
      thumbnail: 'thumb.jpg',
      status: ProductStatus.PUBLISHED,
      categoryId: 'c1',
      categoryPath: '/1/',
      categoryName: 'Thời trang nam',
      minPrice: 150000,
      skuPrices: [150000],
      inStock: true,
      onSale: true,
      ratingAvg: 0,
      reviewCount: 0,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
  });

  it('rethrows error on failure for RabbitMQ retry', async () => {
    const event: IntegrationEvent = {
      id: 'e1',
      name: PRODUCT_UPDATED,
      occurredAt: new Date(),
      data: { productId: 'p123' },
    };
    prismaMock.product.findUnique.mockRejectedValue(new Error('DB failure'));

    await expect(listener.handle(event)).rejects.toThrowError('DB failure');
  });
});
