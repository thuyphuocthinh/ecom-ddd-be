import type { ReviewSortOption } from '../../domain/index.js';

export class GetProductReviewsQuery {
  constructor(
    public readonly productId: string,
    public readonly rating?: number,
    public readonly sort: ReviewSortOption = 'newest',
    public readonly cursor?: string,
    public readonly limit: number = 10,
  ) {}
}
