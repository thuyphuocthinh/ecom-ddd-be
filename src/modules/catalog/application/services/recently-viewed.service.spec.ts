import { vi, describe, it, expect, beforeEach } from 'vitest';
import { Price, Product, SkuAttributes } from '../../domain/index.js';
import { RecentlyViewedService } from './recently-viewed.service.js';

const makeProduct = (id: string) => {
  const product = Product.create(
    { categoryId: 'cat-1', name: `Product ${id}` },
    id,
  );
  product.addSku(
    {
      price: Price.create(100),
      attributes: SkuAttributes.create({ color: 'black' }),
      skuCode: `SKU-${id}`,
    },
    `sku-${id}`,
  );
  return product;
};

describe('RecentlyViewedService', () => {
  let storeMock: {
    record: ReturnType<typeof vi.fn>;
    sync: ReturnType<typeof vi.fn>;
    listIds: ReturnType<typeof vi.fn>;
    clear: ReturnType<typeof vi.fn>;
  };
  let productRepoMock: {
    findPublishedByIds: ReturnType<typeof vi.fn>;
    findInStockSkuIds: ReturnType<typeof vi.fn>;
  };
  let service: RecentlyViewedService;

  beforeEach(() => {
    storeMock = {
      record: vi.fn().mockResolvedValue(undefined),
      sync: vi.fn().mockResolvedValue(undefined),
      listIds: vi.fn().mockResolvedValue(['p2', 'p1']),
      clear: vi.fn().mockResolvedValue(undefined),
    };
    productRepoMock = {
      findPublishedByIds: vi
        .fn()
        .mockResolvedValue([makeProduct('p2'), makeProduct('p1')]),
      findInStockSkuIds: vi.fn().mockResolvedValue(new Set(['sku-p2'])),
    };
    service = new RecentlyViewedService(
      storeMock as any,
      productRepoMock as any,
    );
  });

  it('record() trims productId and skips blank strings', async () => {
    await service.record('u1', '  p1  ');
    expect(storeMock.record).toHaveBeenCalledWith('u1', 'p1');

    storeMock.record.mockClear();
    await service.record('u1', '   ');
    expect(storeMock.record).not.toHaveBeenCalled();
  });

  it('sync() filters blank IDs and forwards normalized IDs', async () => {
    await service.sync('u1', [' p1 ', '', ' p2 ']);
    expect(storeMock.sync).toHaveBeenCalledWith('u1', ['p1', 'p2']);

    storeMock.sync.mockClear();
    await service.sync('u1', ['', '  ']);
    expect(storeMock.sync).not.toHaveBeenCalled();
  });

  it('listProducts() short-circuits when store has no IDs', async () => {
    storeMock.listIds.mockResolvedValue([]);

    const result = await service.listProducts('u1', 8);

    expect(result.products).toEqual([]);
    expect(result.inStockSkuIds.size).toBe(0);
    expect(productRepoMock.findPublishedByIds).not.toHaveBeenCalled();
  });

  it('listProducts() loads published products and in-stock SKUs in store order', async () => {
    const result = await service.listProducts('u1', 8);

    expect(storeMock.listIds).toHaveBeenCalledWith('u1', 8);
    expect(productRepoMock.findPublishedByIds).toHaveBeenCalledWith([
      'p2',
      'p1',
    ]);
    expect(productRepoMock.findInStockSkuIds).toHaveBeenCalledWith([
      'sku-p2',
      'sku-p1',
    ]);
    expect(result.products.map((p) => p.id)).toEqual(['p2', 'p1']);
    expect(result.inStockSkuIds.has('sku-p2')).toBe(true);
  });

  it('clear() delegates to store', async () => {
    await service.clear('u1');
    expect(storeMock.clear).toHaveBeenCalledWith('u1');
  });
});
