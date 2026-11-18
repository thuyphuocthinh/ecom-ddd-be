import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AdminProductController } from './admin-product.controller.js';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { GetProductCountsQuery } from '../../application/index.js';

describe('AdminProductController', () => {
  let controller: AdminProductController;
  let commandBus: Partial<CommandBus>;
  let queryBus: Partial<QueryBus>;

  beforeEach(() => {
    commandBus = { execute: vi.fn() };
    queryBus = { execute: vi.fn() };
    controller = new AdminProductController(
      commandBus as CommandBus,
      queryBus as QueryBus,
    );
  });

  describe('counts', () => {
    it('asks the query bus for the product counts and returns them as they are', async () => {
      const counts = { ALL: 36, PUBLISHED: 25, DRAFT: 8, ARCHIVED: 3 };
      (queryBus.execute as ReturnType<typeof vi.fn>).mockResolvedValue(counts);

      const result = await controller.counts();

      expect(queryBus.execute).toHaveBeenCalledWith(
        expect.any(GetProductCountsQuery),
      );
      expect(result).toBe(counts);
    });
  });

  describe('createProduct', () => {
    it('executes CreateProductCommand and returns the mapped product response', async () => {
      const mockProduct = {
        id: 'prod-1',
        slug: 'test-product',
        getProps: () => ({
          name: 'Test Product',
          categoryId: 'cat-1',
          description: 'Test Description',
          thumbnail: 'thumb.jpg',
          images: [],
          status: 'DRAFT',
          skus: [],
        }),
      };
      (commandBus.execute as ReturnType<typeof vi.fn>).mockResolvedValue(
        mockProduct,
      );

      const dto = {
        categoryId: 'cat-1',
        name: 'Test Product',
        description: 'Test Description',
        thumbnail: 'thumb.jpg',
        skus: [],
        images: [],
      };

      const result = await controller.createProduct(dto as any);

      expect(commandBus.execute).toHaveBeenCalledOnce();
      expect(result).toHaveProperty('id', 'prod-1');
      expect(result).toHaveProperty('name', 'Test Product');
    });
  });
});
