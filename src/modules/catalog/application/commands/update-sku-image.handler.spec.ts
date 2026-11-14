import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UpdateSkuImageHandler } from './update-sku-image.handler.js';
import { UpdateSkuImageCommand } from './update-sku-image.command.js';
import { Product, Sku, Price, SkuAttributes } from '../../domain/index.js';

describe('UpdateSkuImageHandler', () => {
  let handler: UpdateSkuImageHandler;
  let mockProductRepo: any;

  beforeEach(() => {
    mockProductRepo = {
      findById: vi.fn(),
      save: vi.fn().mockResolvedValue(undefined),
    };
    handler = new UpdateSkuImageHandler(mockProductRepo);
  });

  it('should update SKU image and save product', async () => {
    const product = Product.create({
      categoryId: 'cat-1',
      name: 'Test Product',
    });
    product.addSku(
      {
        price: Price.create(100000),
        attributes: SkuAttributes.create({ size: 'M' }),
        skuCode: 'TEST-M',
      },
      'sku-123',
    );

    mockProductRepo.findById.mockResolvedValue(product);

    const command = new UpdateSkuImageCommand(
      product.id,
      'sku-123',
      'https://example.com/sku.jpg',
    );

    const result = await handler.execute(command);

    const sku = result.skus.find((s) => s.id === 'sku-123');
    expect(sku?.imageUrl).toBe('https://example.com/sku.jpg');
    expect(mockProductRepo.save).toHaveBeenCalledWith(product);
  });

  it('should allow clearing SKU image with null', async () => {
    const product = Product.create({
      categoryId: 'cat-1',
      name: 'Test Product',
    });
    product.addSku(
      {
        price: Price.create(100000),
        attributes: SkuAttributes.create({ size: 'M' }),
        skuCode: 'TEST-M',
        imageUrl: 'https://example.com/old.jpg',
      },
      'sku-123',
    );

    mockProductRepo.findById.mockResolvedValue(product);

    const command = new UpdateSkuImageCommand(product.id, 'sku-123', null);

    const result = await handler.execute(command);

    const sku = result.skus.find((s) => s.id === 'sku-123');
    expect(sku?.imageUrl).toBeNull();
    expect(mockProductRepo.save).toHaveBeenCalledWith(product);
  });
});
