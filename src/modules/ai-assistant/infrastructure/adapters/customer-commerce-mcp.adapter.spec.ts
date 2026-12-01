import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ShippingService } from '../../../shipping/application/services/shipping.service.js';
import { CustomerCommerceMcpAdapter } from './customer-commerce-mcp.adapter.js';

describe('CustomerCommerceMcpAdapter', () => {
  let queryBus: { execute: ReturnType<typeof vi.fn> };
  let commandBus: { execute: ReturnType<typeof vi.fn> };
  let shippingService: { estimateFeeForUser: ReturnType<typeof vi.fn> };
  let adapter: CustomerCommerceMcpAdapter;

  beforeEach(() => {
    queryBus = { execute: vi.fn() };
    commandBus = { execute: vi.fn() };
    shippingService = { estimateFeeForUser: vi.fn() };
    adapter = new CustomerCommerceMcpAdapter(
      queryBus as unknown as QueryBus,
      commandBus as unknown as CommandBus,
      shippingService as unknown as ShippingService,
    );
  });

  it('maps Address domain entities to plain McpAddressSummary objects', async () => {
    queryBus.execute.mockResolvedValue([
      {
        id: 'addr-1',
        userId: 'user-1',
        label: 'Nha',
        recipientName: 'Nguyen Van A',
        phone: '0901234567',
        street: '123 Le Loi',
        wardName: 'Phuong Ben Thanh',
        provinceName: 'TP Ho Chi Minh',
        isDefault: true,
      },
    ]);

    const result = await adapter.listAddresses('user-1');

    expect(result).toEqual([
      {
        id: 'addr-1',
        label: 'Nha',
        recipientName: 'Nguyen Van A',
        phone: '0901234567',
        street: '123 Le Loi',
        wardName: 'Phuong Ben Thanh',
        provinceName: 'TP Ho Chi Minh',
        isDefault: true,
      },
    ]);
  });

  it('maps ListOrdersQuery page and GetOrderQuery detail with ISO timestamps', async () => {
    const createdAt = new Date('2026-11-27T10:00:00.000Z');
    queryBus.execute.mockResolvedValueOnce({
      data: [
        {
          id: 'ord-1',
          status: 'CONFIRMED',
          paymentMethod: 'COD',
          total: 250000,
          itemCount: 2,
          createdAt,
        },
      ],
      meta: { limit: 10, nextCursor: null, hasMore: false },
    });

    const list = await adapter.listOrders({
      userId: 'user-1',
      limit: 10,
      status: 'CONFIRMED',
    });

    expect(list).toEqual({
      data: [
        {
          id: 'ord-1',
          status: 'CONFIRMED',
          paymentMethod: 'COD',
          total: 250000,
          itemCount: 2,
          createdAt: '2026-11-27T10:00:00.000Z',
        },
      ],
      meta: { limit: 10, nextCursor: null, hasMore: false },
    });

    queryBus.execute.mockResolvedValueOnce({
      id: 'ord-1',
      status: 'CONFIRMED',
      paymentMethod: 'COD',
      subtotal: 220000,
      discountAmount: 0,
      shippingFee: 30000,
      total: 250000,
      voucherCode: null,
      shippingAddress: { street: '123 Le Loi' },
      items: [{ skuId: 'sku-1', quantity: 2 }],
      createdAt,
    });

    const detail = await adapter.getOrderDetail('user-1', 'ord-1');
    expect(detail.createdAt).toBe('2026-11-27T10:00:00.000Z');
    expect(detail.total).toBe(250000);
  });

  it('delegates shipping fee estimation to ShippingService', async () => {
    shippingService.estimateFeeForUser.mockResolvedValue({
      shippingFee: 35000,
    });
    const fee = await adapter.estimateShippingFee({
      userId: 'user-1',
      addressId: 'addr-1',
    });
    expect(fee).toEqual({ shippingFee: 35000 });
    expect(shippingService.estimateFeeForUser).toHaveBeenCalledWith({
      userId: 'user-1',
      addressId: 'addr-1',
    });
  });

  it('delegates cart mutations and voucher queries cleanly', async () => {
    queryBus.execute
      .mockResolvedValueOnce({
        items: [],
        subtotal: 0,
        lineCount: 0,
        quantityCount: 0,
      })
      .mockResolvedValueOnce([{ code: 'SALE50' }])
      .mockResolvedValueOnce({ code: 'SALE50', discountAmount: 50000 });
    commandBus.execute
      .mockResolvedValueOnce({ skuId: 's1', quantity: 2 })
      .mockResolvedValueOnce({ skuId: 's1', quantity: 4 })
      .mockResolvedValueOnce(undefined);

    expect(await adapter.getCart('u1')).toMatchObject({ subtotal: 0 });
    expect(await adapter.listVouchers('u1')).toEqual([{ code: 'SALE50' }]);
    expect(await adapter.previewVoucher('u1', 'SALE50')).toMatchObject({
      discountAmount: 50000,
    });

    expect(await adapter.addToCart('u1', 's1', 2)).toEqual({
      skuId: 's1',
      quantity: 2,
    });
    expect(await adapter.setCartItemQuantity('u1', 's1', 4)).toEqual({
      skuId: 's1',
      quantity: 4,
    });
    await expect(adapter.removeCartItem('u1', 's1')).resolves.toBeUndefined();
  });

  it('finds best usable voucher on current cart sorted by max discount and earliest expiry', async () => {
    queryBus.execute
      .mockResolvedValueOnce({
        items: [],
        subtotal: 500000,
        lineCount: 1,
        quantityCount: 2,
      })
      .mockResolvedValueOnce([
        {
          code: 'EXPIRED_SOON_LOW',
          name: 'Giam 20k',
          discountType: 'FIXED',
          usable: true,
          discountAmount: 20000,
          endsAt: new Date('2026-12-01T00:00:00.000Z'),
        },
        {
          code: 'BEST50',
          name: 'Giam 50k',
          discountType: 'FIXED',
          usable: true,
          discountAmount: 50000,
          endsAt: new Date('2026-12-05T00:00:00.000Z'),
        },
        {
          code: 'BEST50_LATER',
          name: 'Giam 50k muon',
          discountType: 'FIXED',
          usable: true,
          discountAmount: 50000,
          endsAt: new Date('2026-12-10T00:00:00.000Z'),
        },
        {
          code: 'MIN_1M',
          name: 'Khong du dieu kien',
          discountType: 'PERCENT',
          usable: false,
          discountAmount: 200000,
          endsAt: new Date('2026-12-02T00:00:00.000Z'),
        },
      ]);

    const res = await adapter.findBestVoucherForCart('u1');
    expect(res).toEqual({
      cartSubtotal: 500000,
      bestVoucher: {
        code: 'BEST50',
        name: 'Giam 50k',
        discountType: 'FIXED',
        discountAmount: 50000,
        estimatedTotal: 450000,
        endsAt: '2026-12-05T00:00:00.000Z',
      },
      eligibleCount: 3,
      totalChecked: 4,
    });
  });

  it('cancels customer order via CancelOrderCommand and reorders items with partial failure reporting', async () => {
    commandBus.execute.mockResolvedValueOnce(undefined);
    await expect(adapter.cancelMyOrder('u1', 'ord-1')).resolves.toEqual({
      cancelled: true,
      orderId: 'ord-1',
    });

    queryBus.execute.mockResolvedValueOnce({
      id: 'ord-2',
      items: [
        { skuId: 'sku-ok', productName: 'Áo thun', quantity: 2 },
        { skuId: 'sku-oos', productName: 'Quần jean', quantity: 1 },
      ],
    });
    commandBus.execute
      .mockResolvedValueOnce({ skuId: 'sku-ok', quantity: 2 })
      .mockRejectedValueOnce(new Error('Hết hàng'));

    const reorder = await adapter.reorderFromOrder('u1', 'ord-2');
    expect(reorder).toEqual({
      orderId: 'ord-2',
      addedCount: 1,
      addedSkuIds: ['sku-ok'],
      skipped: [
        {
          skuId: 'sku-oos',
          productName: 'Quần jean',
          reason: 'Hết hàng',
        },
      ],
    });
  });
});
