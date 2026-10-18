import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ProductStatus } from '@prisma/client';
import { AdminProductController } from './admin-product.controller.js';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { IdempotencyService, PrismaService } from '@/core/index.js';

describe('AdminProductController', () => {
  let controller: AdminProductController;
  let commandBus: Partial<CommandBus>;
  let queryBus: Partial<QueryBus>;
  let idempotencyService: Partial<IdempotencyService>;
  let prisma: { product: { groupBy: ReturnType<typeof vi.fn> } };

  beforeEach(() => {
    commandBus = { execute: vi.fn() };
    queryBus = { execute: vi.fn() };
    idempotencyService = {
      execute: vi.fn() as unknown as IdempotencyService['execute'],
    };
    prisma = {
      product: {
        groupBy: vi.fn(),
      },
    };

    controller = new AdminProductController(
      commandBus as CommandBus,
      queryBus as QueryBus,
      idempotencyService as IdempotencyService,
      prisma as unknown as PrismaService,
    );
  });

  describe('counts', () => {
    it('should aggregate product counts by status correctly', async () => {
      prisma.product.groupBy.mockResolvedValue([
        { status: ProductStatus.PUBLISHED, _count: { id: 25 } },
        { status: ProductStatus.DRAFT, _count: { id: 8 } },
        { status: ProductStatus.ARCHIVED, _count: { id: 3 } },
      ]);

      const result = await controller.counts();

      expect(prisma.product.groupBy).toHaveBeenCalledWith({
        by: ['status'],
        _count: { id: true },
      });
      expect(result).toEqual({
        ALL: 36,
        [ProductStatus.PUBLISHED]: 25,
        [ProductStatus.DRAFT]: 8,
        [ProductStatus.ARCHIVED]: 3,
      });
    });

    it('should return zeroes when no products exist', async () => {
      prisma.product.groupBy.mockResolvedValue([]);

      const result = await controller.counts();

      expect(result).toEqual({
        ALL: 0,
        [ProductStatus.PUBLISHED]: 0,
        [ProductStatus.DRAFT]: 0,
        [ProductStatus.ARCHIVED]: 0,
      });
    });
  });
});
