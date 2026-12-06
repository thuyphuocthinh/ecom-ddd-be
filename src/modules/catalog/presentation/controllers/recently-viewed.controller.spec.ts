import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { ICurrentUser } from '@/core/index.js';
import { Price, Product, SkuAttributes } from '../../domain/index.js';
import { RecentlyViewedController } from './recently-viewed.controller.js';

const makePublishedProduct = (id: string) => {
  const product = Product.create(
    { categoryId: 'cat-1', name: `Product ${id}` },
    id,
  );
  product.addSku(
    {
      price: Price.create(250),
      attributes: SkuAttributes.create({ size: 'M' }),
      skuCode: `SKU-${id}`,
    },
    `sku-${id}`,
  );
  return product;
};

describe('RecentlyViewedController', () => {
  let serviceMock: {
    listProducts: ReturnType<typeof vi.fn>;
    record: ReturnType<typeof vi.fn>;
    sync: ReturnType<typeof vi.fn>;
    clear: ReturnType<typeof vi.fn>;
  };
  let controller: RecentlyViewedController;
  const user: ICurrentUser = {
    id: 'user-1',
    email: 'buyer@example.com',
    role: 'CUSTOMER' as any,
  };

  beforeEach(() => {
    serviceMock = {
      listProducts: vi.fn().mockResolvedValue({
        products: [makePublishedProduct('p1')],
        inStockSkuIds: new Set(['sku-p1']),
      }),
      record: vi.fn().mockResolvedValue(undefined),
      sync: vi.fn().mockResolvedValue(undefined),
      clear: vi.fn().mockResolvedValue(undefined),
    };
    controller = new RecentlyViewedController(serviceMock as any);
  });

  it('list() returns mapped ProductResponseDto[] directly for ResponseInterceptor', async () => {
    const items = await controller.list(user, { limit: 8 });

    expect(serviceMock.listProducts).toHaveBeenCalledWith('user-1', 8);
    expect(Array.isArray(items)).toBe(true);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: 'p1',
      name: 'Product p1',
      minPrice: 250,
      inStock: true,
    });
  });

  it('record() delegates user.id and dto.productId', async () => {
    await controller.record(user, { productId: 'p99' });
    expect(serviceMock.record).toHaveBeenCalledWith('user-1', 'p99');
  });

  it('sync() delegates user.id and dto.productIds', async () => {
    await controller.sync(user, { productIds: ['p2', 'p1'] });
    expect(serviceMock.sync).toHaveBeenCalledWith('user-1', ['p2', 'p1']);
  });

  it('clear() delegates user.id', async () => {
    await controller.clear(user);
    expect(serviceMock.clear).toHaveBeenCalledWith('user-1');
  });
});
