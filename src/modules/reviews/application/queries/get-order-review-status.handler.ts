import { Inject } from '@nestjs/common';
import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { DomainException, ReviewErrorCodes } from '@/core/index.js';
import {
  REVIEW_REPOSITORY,
  type IReviewRepository,
  type OrderItemReviewLookup,
} from '../../domain/index.js';
import { GetOrderReviewStatusQuery } from './get-order-review-status.query.js';

export interface OrderReviewStatusView {
  orderId: string;
  orderStatus: string;
  items: OrderItemReviewLookup[];
}

@QueryHandler(GetOrderReviewStatusQuery)
export class GetOrderReviewStatusHandler implements IQueryHandler<
  GetOrderReviewStatusQuery,
  OrderReviewStatusView
> {
  constructor(
    @Inject(REVIEW_REPOSITORY)
    private readonly reviewRepo: IReviewRepository,
  ) {}

  async execute(
    query: GetOrderReviewStatusQuery,
  ): Promise<OrderReviewStatusView> {
    const result = await this.reviewRepo.getOrderReviewStatus(query.orderId);
    if (!result.orderFound || result.orderUserId !== query.userId) {
      throw new DomainException(ReviewErrorCodes.ORDER_ITEM_NOT_FOUND);
    }

    return {
      orderId: query.orderId,
      orderStatus: result.orderStatus!,
      items: result.items,
    };
  }
}
