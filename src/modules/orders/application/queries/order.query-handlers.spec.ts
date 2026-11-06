import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ListOrdersHandler } from './order.query-handlers.js';
import { CursorTokenUtil, toOrderId } from '@/core/index.js';
import {
  OrderDomainException,
  OrderStatus,
  type IOrderRepository,
} from '../../domain/index.js';
import { ListOrdersQuery } from './order.queries.js';

describe('ListOrdersHandler', () => {
  let handler: ListOrdersHandler;
  let orderRepoMock: {
    listByUser: ReturnType<typeof vi.fn>;
  };

  const userId = '123e4567-e89b-12d3-a456-426614174001';
  const orderId = toOrderId('123e4567-e89b-12d3-a456-426614174000');
  const createdAt = '2026-11-06T10:00:00.000Z';

  beforeEach(() => {
    orderRepoMock = {
      listByUser: vi.fn().mockResolvedValue({
        data: [],
        meta: { hasMore: false, nextCursor: null },
      }),
    };

    handler = new ListOrdersHandler(
      orderRepoMock as unknown as IOrderRepository,
    );
  });

  it('rejects invalid limit values', async () => {
    await expect(
      handler.execute(new ListOrdersQuery(userId, 0)),
    ).rejects.toThrow(OrderDomainException);

    await expect(
      handler.execute(new ListOrdersQuery(userId, 51)),
    ).rejects.toThrow(OrderDomainException);
  });

  it('passes through when no cursor is provided', async () => {
    const query = new ListOrdersQuery(userId, 10);
    const result = await handler.execute(query);

    expect(result).toBeDefined();
    expect(orderRepoMock.listByUser).toHaveBeenCalledWith(
      userId,
      10,
      undefined,
      {},
    );
  });

  it('validates and resolves valid Opaque Token', async () => {
    const filters = { statuses: [OrderStatus.PENDING] };
    const filterHash = CursorTokenUtil.computeFilterHash(filters);
    const token = CursorTokenUtil.encode({
      createdAt,
      id: orderId,
      filterHash,
    });

    const query = new ListOrdersQuery(userId, 10, token, filters);
    await handler.execute(query);

    expect(orderRepoMock.listByUser).toHaveBeenCalledTimes(1);
    const calledCursor = orderRepoMock.listByUser.mock.calls[0][2];
    expect(calledCursor).toEqual(
      expect.objectContaining({
        id: orderId,
        isLegacy: false,
        filterHash,
      }),
    );
  });

  it('rejects tampered Opaque Token with Invalid cursor', async () => {
    const token = CursorTokenUtil.encode({ createdAt, id: orderId });
    const tampered = `${token.split('.')[0]}.tamperedSig123`;

    const query = new ListOrdersQuery(userId, 10, tampered);
    await expect(handler.execute(query)).rejects.toThrow(OrderDomainException);
    expect(orderRepoMock.listByUser).not.toHaveBeenCalled();
  });

  it('rejects Opaque Token when filter mismatches (Filter Binding)', async () => {
    const tokenFilterHash = CursorTokenUtil.computeFilterHash({
      statuses: [OrderStatus.PENDING],
    });
    const token = CursorTokenUtil.encode({
      createdAt,
      id: orderId,
      filterHash: tokenFilterHash,
    });

    // Request runs with different filter (CONFIRMED)
    const requestFilters = { statuses: [OrderStatus.CONFIRMED] };
    const query = new ListOrdersQuery(userId, 10, token, requestFilters);

    await expect(handler.execute(query)).rejects.toThrow(OrderDomainException);
    expect(orderRepoMock.listByUser).not.toHaveBeenCalled();
  });

  it('allows legacy raw ID and marks isLegacy = true', async () => {
    const legacyCursor = 'legacy-order-raw-id';
    const query = new ListOrdersQuery(userId, 10, legacyCursor);

    await handler.execute(query);

    expect(orderRepoMock.listByUser).toHaveBeenCalledWith(
      userId,
      10,
      expect.objectContaining({
        id: legacyCursor,
        isLegacy: true,
      }),
      {},
    );
  });
});
