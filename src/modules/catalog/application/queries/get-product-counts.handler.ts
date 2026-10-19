import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import type {
  IProductRepository,
  ProductStatusCounts,
} from '../../domain/index.js';
import { GetProductCountsQuery } from './get-product-counts.query.js';

@QueryHandler(GetProductCountsQuery)
export class GetProductCountsHandler implements IQueryHandler<
  GetProductCountsQuery,
  ProductStatusCounts
> {
  constructor(
    @Inject('IProductRepository')
    private readonly productRepo: IProductRepository,
  ) {}

  execute(): Promise<ProductStatusCounts> {
    return this.productRepo.countByStatus();
  }
}
