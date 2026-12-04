import { vi, describe, it, expect, beforeEach } from 'vitest';
import { UpdateCategoryHandler } from './update-category.handler.js';
import { UpdateCategoryCommand } from './update-category.command.js';
import { Category, CatalogDomainException } from '../../domain/index.js';
import { CatalogErrorCodes } from '@/core/index.js';

describe('UpdateCategoryHandler', () => {
  let categoryRepo: any;
  let productRepo: any;
  let jobs: any;
  let redis: any;
  let handler: UpdateCategoryHandler;

  beforeEach(() => {
    categoryRepo = {
      findById: vi.fn(),
      save: vi.fn().mockResolvedValue(undefined),
    };
    productRepo = {
      findPublishedIdsByCategoryPath: vi
        .fn()
        .mockResolvedValue(['prod_1', 'prod_2']),
    };
    jobs = { enqueue: vi.fn().mockResolvedValue(undefined) };
    redis = { bumpVersion: vi.fn().mockResolvedValue(2) };

    handler = new UpdateCategoryHandler(categoryRepo, productRepo, jobs, redis);
  });

  it('throws CAT-002 when category does not exist', async () => {
    categoryRepo.findById.mockResolvedValue(null);

    await expect(
      handler.execute(new UpdateCategoryCommand('missing', 'New Name')),
    ).rejects.toThrow(CatalogDomainException);
    await expect(
      handler.execute(new UpdateCategoryCommand('missing', 'New Name')),
    ).rejects.toMatchObject({
      code: CatalogErrorCodes.CATEGORY_NOT_FOUND.code,
    });
  });

  it('enqueues ES bulk sync and invalidates search cache when name changes', async () => {
    const category = Category.create('Old Name', null, 'cat_1');
    categoryRepo.findById.mockResolvedValue(category);

    const updated = await handler.execute(
      new UpdateCategoryCommand('cat_1', 'New Name'),
    );

    expect(updated.name).toBe('New Name');
    expect(categoryRepo.save).toHaveBeenCalledWith(category);
    expect(redis.bumpVersion).toHaveBeenCalled();
    expect(productRepo.findPublishedIdsByCategoryPath).toHaveBeenCalledWith(
      '/cat_1/',
    );
    expect(jobs.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'product-search-bulk-sync' }),
      { productIds: ['prod_1', 'prod_2'] },
    );
  });

  it('does not re-index products when only isActive changes without a name change', async () => {
    const category = Category.create('Electronics', null, 'cat_1');
    categoryRepo.findById.mockResolvedValue(category);

    await handler.execute(
      new UpdateCategoryCommand('cat_1', 'Electronics', false),
    );

    expect(categoryRepo.save).toHaveBeenCalledWith(category);
    expect(productRepo.findPublishedIdsByCategoryPath).not.toHaveBeenCalled();
    expect(jobs.enqueue).not.toHaveBeenCalled();
  });
});
