import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import {
  CURSOR_MAX_PAGE_SIZE,
  OrderErrorCodes,
  type CursorPage,
  CursorTokenUtil,
  type OrderId,
  type ParsedCursor,
} from '@/core/index.js';
import {
  ALL_ORDER_STATUSES,
  OrderDomainException,
  isValidOrderCode,
  type IOrderRepository,
  type Order,
  type OrderListFilters,
  type OrderStatusCounts,
} from '../../domain/index.js';
import {
  CountOrdersByStatusQuery,
  FindStuckPaymentOrdersQuery,
  GetOrderByIdQuery,
  GetOrderQuery,
  ListOrdersQuery,
} from './order.queries.js';

const refuse = (reason: string): never => {
  throw new OrderDomainException(OrderErrorCodes.DOMAIN_EXCEPTION, { reason });
};

/**
 * The filters are checked at the door (the DTO) and again here, so a caller that is not the
 * controller cannot slip a bad value into a query.
 */
function checkFilters(filters: OrderListFilters): void {
  const { statuses, createdFrom, createdTo, code } = filters;
  if (statuses !== undefined) {
    if (
      statuses.length === 0 ||
      statuses.length > ALL_ORDER_STATUSES.length ||
      statuses.some((status) => !ALL_ORDER_STATUSES.includes(status))
    ) {
      refuse('status must be a list of known order statuses');
    }
  }
  for (const [name, value] of [
    ['createdFrom', createdFrom],
    ['createdTo', createdTo],
  ] as const) {
    if (value !== undefined && Number.isNaN(value.getTime())) {
      refuse(`${name} is not a valid time`);
    }
  }
  if (createdFrom && createdTo && createdFrom > createdTo) {
    refuse('createdFrom must not be after createdTo');
  }
  if (code !== undefined && !isValidOrderCode(code)) {
    refuse('q must be 6 to 36 characters from 0-9, a-f and -');
  }
}

@QueryHandler(GetOrderQuery)
export class GetOrderHandler implements IQueryHandler<GetOrderQuery, Order> {
  constructor(
    @Inject('IOrderRepository') private readonly orders: IOrderRepository,
  ) {}

  async execute({ userId, orderId }: GetOrderQuery): Promise<Order> {
    const order = await this.orders.findByIdForUser(userId, orderId);
    // The same answer for an order of another user as for one that does not exist
    if (!order) throw new OrderDomainException(OrderErrorCodes.NOT_FOUND);
    return order;
  }
}

@QueryHandler(ListOrdersQuery)
export class ListOrdersHandler implements IQueryHandler<
  ListOrdersQuery,
  CursorPage<Order>
> {
  constructor(
    @Inject('IOrderRepository') private readonly orders: IOrderRepository,
  ) {}

  async execute({
    userId,
    limit,
    cursor,
    filters,
  }: ListOrdersQuery): Promise<CursorPage<Order>> {
    if (!Number.isInteger(limit) || limit < 1 || limit > CURSOR_MAX_PAGE_SIZE) {
      throw new OrderDomainException(OrderErrorCodes.DOMAIN_EXCEPTION, {
        reason: `limit must be a whole number from 1 to ${CURSOR_MAX_PAGE_SIZE}`,
      });
    }
    checkFilters(filters);

    // Thẩm định bảo mật Opaque Token tại tầng Application (Clean Architecture)
    let parsedCursor: ParsedCursor<OrderId> | null = null;
    if (cursor) {
      const filterHash = CursorTokenUtil.computeFilterHash(filters);
      try {
        parsedCursor = CursorTokenUtil.parse<OrderId>(cursor, {
          expectedFilterHash: filterHash,
        });
      } catch {
        throw new OrderDomainException(OrderErrorCodes.DOMAIN_EXCEPTION, {
          reason: 'Invalid cursor',
        });
      }
    }

    const page = await this.orders.listByUser(
      userId,
      limit,
      parsedCursor ?? cursor,
      filters,
    );

    // A cursor that is not one of this user's orders: refused, never answered with someone else's data
    if (!page) {
      throw new OrderDomainException(OrderErrorCodes.DOMAIN_EXCEPTION, {
        reason: 'Invalid cursor',
      });
    }
    return page;
  }
}

@QueryHandler(CountOrdersByStatusQuery)
export class CountOrdersByStatusHandler implements IQueryHandler<
  CountOrdersByStatusQuery,
  OrderStatusCounts
> {
  constructor(
    @Inject('IOrderRepository') private readonly orders: IOrderRepository,
  ) {}

  execute({
    userId,
    filters,
  }: CountOrdersByStatusQuery): Promise<OrderStatusCounts> {
    if (filters.statuses !== undefined) {
      refuse('status cannot be used to count orders by status');
    }
    checkFilters(filters);
    return this.orders.countByStatus(userId, filters);
  }
}

@QueryHandler(FindStuckPaymentOrdersQuery)
export class FindStuckPaymentOrdersHandler implements IQueryHandler<
  FindStuckPaymentOrdersQuery,
  string[]
> {
  constructor(
    @Inject('IOrderRepository') private readonly orders: IOrderRepository,
  ) {}

  execute({
    olderThanSeconds,
    limit,
  }: FindStuckPaymentOrdersQuery): Promise<string[]> {
    if (
      !Number.isInteger(olderThanSeconds) ||
      olderThanSeconds < 0 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 1000
    ) {
      throw new OrderDomainException(OrderErrorCodes.DOMAIN_EXCEPTION, {
        reason:
          'A whole number of seconds and a limit from 1 to 1000 are needed',
      });
    }
    return this.orders.findStuckPaymentOrderIds(olderThanSeconds, limit);
  }
}

@QueryHandler(GetOrderByIdQuery)
export class GetOrderByIdHandler implements IQueryHandler<
  GetOrderByIdQuery,
  Order
> {
  constructor(
    @Inject('IOrderRepository') private readonly orders: IOrderRepository,
  ) {}

  async execute({ orderId }: GetOrderByIdQuery): Promise<Order> {
    const order = await this.orders.findById(orderId);
    if (!order) throw new OrderDomainException(OrderErrorCodes.NOT_FOUND);
    return order;
  }
}
