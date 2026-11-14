import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UpdateProductHandler } from './update-product.handler.js';
import { UpdateProductCommand } from './update-product.command.js';
import {
  Product,
  Category,
  CatalogDomainException,
} from '../../domain/index.js';
import { CatalogErrorCodes } from '@/core/index.js';

describe('UpdateProductHandler', () => {
  let handler: UpdateProductHandler;
  let mockProductRepo: any;
  let mockCategoryRepo: any;

  beforeEach(() => {
    mockProductRepo = {
      findById: vi.fn(),
      save: vi.fn().mockResolvedValue(undefined),
    };
    mockCategoryRepo = {
      findById: vi.fn(),
    };
    handler = new UpdateProductHandler(mockProductRepo, mockCategoryRepo);
  });

  it('should change category when categoryId is different and category exists', async () => {
    const product = Product.create({
      categoryId: 'cat-old',
      name: 'Old Name',
    });
    mockProductRepo.findById.mockResolvedValue(product);

    const newCategory = Category.create('New Category', null, 'cat-new');
    mockCategoryRepo.findById.mockResolvedValue(newCategory);

    const command = new UpdateProductCommand(
      product.id,
      'New Name',
      'New Desc',
      undefined,
      undefined,
      'cat-new',
    );

    const result = await handler.execute(command);

    expect(result.categoryId).toBe('cat-new');
    expect(result.name).toBe('New Name');
    expect(mockCategoryRepo.findById).toHaveBeenCalledWith('cat-new');
    expect(mockProductRepo.save).toHaveBeenCalledWith(product);
  });

  it('should not query categoryRepo if categoryId is unchanged', async () => {
    const product = Product.create({
      categoryId: 'cat-same',
      name: 'Product Name',
    });
    mockProductRepo.findById.mockResolvedValue(product);

    const command = new UpdateProductCommand(
      product.id,
      'Updated Name',
      undefined,
      undefined,
      undefined,
      'cat-same', // same categoryId
    );

    const result = await handler.execute(command);

    expect(result.name).toBe('Updated Name');
    expect(mockCategoryRepo.findById).not.toHaveBeenCalled();
    expect(mockProductRepo.save).toHaveBeenCalledWith(product);
  });

  it('should throw 404 CATEGORY_NOT_FOUND if new category does not exist', async () => {
    const product = Product.create({
      categoryId: 'cat-old',
      name: 'Product Name',
    });
    mockProductRepo.findById.mockResolvedValue(product);
    mockCategoryRepo.findById.mockResolvedValue(null);

    const command = new UpdateProductCommand(
      product.id,
      'Name',
      undefined,
      undefined,
      undefined,
      'cat-non-existent',
    );

    await expect(handler.execute(command)).rejects.toThrowError(
      new CatalogDomainException(
        CatalogErrorCodes.CATEGORY_NOT_FOUND,
        'Category with ID cat-non-existent not found',
      ),
    );
  });
});
