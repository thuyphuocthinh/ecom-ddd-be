import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AdminProductController } from './admin-product.controller.js';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { IdempotencyService } from '@/core/index.js';
import { GetProductCountsQuery } from '../../application/index.js';

describe('AdminProductController', () => {
  let controller: AdminProductController;
  let commandBus: Partial<CommandBus>;
  let queryBus: Partial<QueryBus>;
  let idempotencyService: Partial<IdempotencyService>;

  beforeEach(() => {
    commandBus = { execute: vi.fn() };
    queryBus = { execute: vi.fn() };
    idempotencyService = {
      execute: vi.fn() as unknown as IdempotencyService['execute'],
    };
    controller = new AdminProductController(
      commandBus as CommandBus,
      queryBus as QueryBus,
      idempotencyService as IdempotencyService,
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
});
