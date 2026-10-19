import { describe, it, expect, vi } from 'vitest';
import { PrismaProductRepository } from './prisma-product.repository.js';

describe('PrismaProductRepository.countByStatus', () => {
  const repositoryWith = (groups: unknown[]) => {
    const groupBy = vi.fn().mockResolvedValue(groups);
    const prisma = { product: { groupBy } };
    return {
      groupBy,
      repository: new PrismaProductRepository(prisma as any, {} as any),
    };
  };

  it('counts each status and adds them up in ALL', async () => {
    const { repository, groupBy } = repositoryWith([
      { status: 'PUBLISHED', _count: { id: 25 } },
      { status: 'DRAFT', _count: { id: 8 } },
      { status: 'ARCHIVED', _count: { id: 3 } },
    ]);

    expect(await repository.countByStatus()).toEqual({
      ALL: 36,
      PUBLISHED: 25,
      DRAFT: 8,
      ARCHIVED: 3,
    });
    expect(groupBy).toHaveBeenCalledWith({
      by: ['status'],
      _count: { id: true },
    });
  });

  it('keeps a status that has no product at 0, and returns zeroes for an empty catalog', async () => {
    const { repository } = repositoryWith([
      { status: 'DRAFT', _count: { id: 2 } },
    ]);
    expect(await repository.countByStatus()).toEqual({
      ALL: 2,
      PUBLISHED: 0,
      DRAFT: 2,
      ARCHIVED: 0,
    });

    const empty = repositoryWith([]);
    expect(await empty.repository.countByStatus()).toEqual({
      ALL: 0,
      PUBLISHED: 0,
      DRAFT: 0,
      ARCHIVED: 0,
    });
  });
});
