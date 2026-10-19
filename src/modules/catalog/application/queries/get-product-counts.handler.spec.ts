import { vi, describe, it, expect } from 'vitest';
import { GetProductCountsHandler } from './get-product-counts.handler.js';

describe('GetProductCountsHandler', () => {
  it('returns what the repository counted', async () => {
    const counts = { ALL: 6, PUBLISHED: 3, DRAFT: 2, ARCHIVED: 1 };
    const productRepo = { countByStatus: vi.fn().mockResolvedValue(counts) };
    const handler = new GetProductCountsHandler(productRepo as any);

    const result = await handler.execute();

    expect(result).toBe(counts);
    expect(productRepo.countByStatus).toHaveBeenCalledTimes(1);
  });
});
