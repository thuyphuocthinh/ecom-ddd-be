import { describe, it, expect } from 'vitest';
import { Order, MAX_ORDER_ITEMS } from './order.entity.js';
import type { NewOrderItem, ShippingAddress } from './order.entity.js';
import { OrderStatus, PaymentMethod } from '../order-status.js';
import { deriveOrderId } from '../services/order-identity.js';
import {
  ORDER_CREATED,
  ORDER_STATUS_CHANGED,
  orderCreatedEvent,
  orderStatusChangedEvent,
} from '../events/order-events.js';

const ADDRESS: ShippingAddress = {
  recipientName: 'Nguyễn Văn A',
  phone: '0912345678',
  provinceCode: '01',
  provinceName: 'Thành phố Hà Nội',
  wardCode: '00004',
  wardName: 'Phường Ba Đình',
  street: '12 Bạch Đằng',
  label: 'Nhà',
};

const item = (
  skuId: string,
  overrides: Partial<NewOrderItem> = {},
): NewOrderItem => ({
  skuId,
  productName: `Product ${skuId}`,
  thumbnail: null,
  attributes: { color: 'White' },
  unitPrice: 1000,
  quantity: 1,
  ...overrides,
});

const make = (overrides: Record<string, unknown> = {}) =>
  Order.create({
    userId: 'user-1',
    idempotencyKey: 'checkout-attempt-0001',
    paymentMethod: PaymentMethod.ONLINE,
    shippingAddress: ADDRESS,
    items: [
      item('A', { unitPrice: 3990000, quantity: 2 }),
      item('B', { unitPrice: 199000.5 }),
    ],
    expiresAt: new Date('2026-10-11T09:00:00.000Z'),
    ...overrides,
  });

const failure = (run: () => unknown) => {
  try {
    run();
  } catch (error: any) {
    return { code: error.code, details: error.details };
  }
  throw new Error('should have failed');
};

describe('Order.create', () => {
  it('starts PENDING at version 1, with no stock to put back', () => {
    const order = make();

    expect(order.status).toBe(OrderStatus.PENDING);
    expect(order.version).toBe(1);
    expect(order.stockReturnPending).toBe(false);
    expect(order.paymentMethod).toBe(PaymentMethod.ONLINE);
  });

  it('takes its id from the user and the key', () => {
    expect(make().id).toBe(deriveOrderId('user-1', 'checkout-attempt-0001'));
    expect(make({ userId: 'user-2' }).id).not.toBe(make().id);
  });

  it('works out each line total and the order total exactly', () => {
    const order = make();

    expect(order.items.map((i) => [i.skuId, i.lineTotal])).toEqual([
      ['A', 7980000],
      ['B', 199000.5],
    ]);
    expect(order.total).toBe(8179000.5);
    expect(order.itemCount).toBe(2);
  });

  it('keeps a copy of what was bought and where it goes', () => {
    const order = make();

    expect(order.items[0]).toMatchObject({
      productName: 'Product A',
      attributes: { color: 'White' },
      unitPrice: 3990000,
      quantity: 2,
    });
    expect(order.shippingAddress).toEqual(ADDRESS);
  });

  it.each([PaymentMethod.ONLINE, PaymentMethod.COD])(
    'accepts payment method %s',
    (method) => {
      expect(make({ paymentMethod: method }).paymentMethod).toBe(method);
    },
  );

  it('refuses a key that is not acceptable with ORD-005', () => {
    expect(failure(() => make({ idempotencyKey: 'short' })).code).toBe(
      'ORD-005',
    );
    expect(
      failure(() => make({ idempotencyKey: 'has spaces in it' })).code,
    ).toBe('ORD-005');
  });

  it.each([
    ['an unknown payment method', { paymentMethod: 'CHEQUE' }],
    ['no user', { userId: '' }],
    ['no items', { items: [] }],
    ['the same SKU twice', { items: [item('A'), item('A')] }],
    ['a zero quantity', { items: [item('A', { quantity: 0 })] }],
    ['a fractional quantity', { items: [item('A', { quantity: 1.5 })] }],
    ['more than 1000 of one item', { items: [item('A', { quantity: 1001 })] }],
    ['a negative price', { items: [item('A', { unitPrice: -1 })] }],
    [
      'a price that is not a number',
      { items: [item('A', { unitPrice: NaN })] },
    ],
    ['an invalid expiry', { expiresAt: new Date('nope') }],
  ])('refuses %s with ORD-000', (_, bad) => {
    expect(failure(() => make(bad)).code).toBe('ORD-000');
  });

  it('accepts 50 items but not 51', () => {
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => item(`S${i}`));

    expect(() => make({ items: many(MAX_ORDER_ITEMS) })).not.toThrow();
    expect(failure(() => make({ items: many(MAX_ORDER_ITEMS + 1) })).code).toBe(
      'ORD-000',
    );
  });

  it('refuses a total that the database column could not hold', () => {
    const huge = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        item(`S${i}`, { unitPrice: 99999999.99, quantity: 99 }),
      );

    expect(() => make({ items: huge(1) })).not.toThrow();
    expect(failure(() => make({ items: huge(50) })).details.reason).toMatch(
      /too large/,
    );
  });

  it('accepts a free item (price 0) and the largest quantity', () => {
    const order = make({
      items: [item('A', { unitPrice: 0, quantity: 1000 })],
    });

    expect(order.total).toBe(0);
  });
});

describe('Order.create with a voucher (AC-24)', () => {
  const voucher = (discountAmount: number) => ({
    voucherId: 'voucher-1',
    code: 'GIAM50K',
    discountAmount,
  });

  it('the total is the goods minus the discount, the lines stay as they are', () => {
    const order = make({ voucher: voucher(50_000) });

    expect(order.subtotal).toBe(8179000.5);
    expect(order.discountAmount).toBe(50_000);
    expect(order.total).toBe(8129000.5);
    expect(order.items.map((i) => i.lineTotal)).toEqual([7980000, 199000.5]);
    expect(order).toMatchObject({
      voucherId: 'voucher-1',
      voucherCode: 'GIAM50K',
      voucherReturnPending: false,
    });
  });

  it('is exact to the hundredth', () => {
    const order = make({ voucher: voucher(0.25) });

    expect(order.total).toBe(8179000.25);
    expect(order.subtotal).toBe(8179000.5);
  });

  it('without a voucher: no discount, the total is the goods, nothing to give back', () => {
    const order = make();

    expect(order).toMatchObject({
      voucherId: null,
      voucherCode: null,
      discountAmount: 0,
      voucherReturnPending: false,
      total: 8179000.5,
      shippingFee: 0,
    });
    expect(order.subtotal).toBe(order.total);
  });

  it('adds shipping fee to total correctly', () => {
    const order = make({ shippingFee: 30_000 });

    expect(order.shippingFee).toBe(30_000);
    expect(order.subtotal).toBe(8179000.5);
    expect(order.total).toBe(8209000.5);
  });

  it('calculates totalWeightInGrams from all order items with custom weight or default 500g', () => {
    const order = make({
      items: [
        {
          skuId: 'sku-1',
          productName: 'Item 1',
          thumbnail: null,
          attributes: {},
          unitPrice: 100_000,
          quantity: 2,
          weightInGrams: 300,
        },
        {
          skuId: 'sku-2',
          productName: 'Item 2',
          thumbnail: null,
          attributes: {},
          unitPrice: 200_000,
          quantity: 1,
          weightInGrams: 700,
        },
      ],
    });

    expect(order.totalWeightInGrams).toBe(2 * 300 + 1 * 700); // 1300g
  });

  it('calculates total with both voucher discount and shipping fee', () => {
    const order = make({ voucher: voucher(50_000), shippingFee: 25_000 });

    expect(order.subtotal).toBe(8179000.5);
    expect(order.discountAmount).toBe(50_000);
    expect(order.shippingFee).toBe(25_000);
    expect(order.total).toBe(8154000.5); // 8179000.5 - 50000 + 25000
  });

  it.each([[-1], [-1000], [Number.NaN], [Number.POSITIVE_INFINITY]])(
    'refuses negative or invalid shipping fee %s (ORD-000)',
    (fee) => {
      expect(failure(() => make({ shippingFee: fee })).code).toBe('ORD-000');
    },
  );

  it.each([[0], [-1], [Number.NaN], [Number.POSITIVE_INFINITY]])(
    'refuses a voucher that takes %s off (ORD-000)',
    (discount) => {
      expect(failure(() => make({ voucher: voucher(discount) })).code).toBe(
        'ORD-000',
      );
    },
  );

  it('refuses a voucher that would take off the whole order, or more (ORD-000)', () => {
    expect(failure(() => make({ voucher: voucher(8179000.5) })).code).toBe(
      'ORD-000',
    );
    expect(failure(() => make({ voucher: voucher(9_000_000) })).code).toBe(
      'ORD-000',
    );
  });

  it('an order read back from the database keeps its voucher, and one from before vouchers has none', () => {
    const order = make({ voucher: voucher(50_000) });
    const restored = Order.restore({
      ...order,
      voucherReturnPending: true,
    } as never);
    expect(restored).toMatchObject({
      voucherId: 'voucher-1',
      discountAmount: 50_000,
      voucherReturnPending: true,
    });
    expect(restored.subtotal).toBe(8179000.5);

    const old = Order.restore({
      id: 'o',
      userId: 'u',
      idempotencyKey: 'k',
      paymentMethod: PaymentMethod.COD,
      status: OrderStatus.PENDING,
      version: 1,
      stockReturnPending: false,
      total: 100,
      shippingAddress: ADDRESS,
      items: [],
      expiresAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    expect(old).toMatchObject({
      voucherId: null,
      voucherCode: null,
      discountAmount: 0,
      voucherReturnPending: false,
      shippingFee: 0,
    });
    expect(old.subtotal).toBe(100);

    const withFee = Order.restore({
      id: 'o2',
      userId: 'u',
      idempotencyKey: 'k2',
      paymentMethod: PaymentMethod.ONLINE,
      status: OrderStatus.PENDING,
      version: 1,
      stockReturnPending: false,
      total: 130,
      shippingFee: 30,
      shippingAddress: ADDRESS,
      items: [],
      expiresAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    expect(withFee.shippingFee).toBe(30);
    expect(withFee.subtotal).toBe(100);
  });

  it('order.created tells what the voucher took off, and still nothing personal', () => {
    const order = make({ voucher: voucher(50_000) });

    const event = orderCreatedEvent(order);

    expect(event.payload).toMatchObject({
      total: 8129000.5,
      subtotal: 8179000.5,
      discountAmount: 50_000,
      voucherCode: 'GIAM50K',
    });
    expect(JSON.stringify(event)).not.toContain('0912345678');
  });
});

describe('Order.canMoveTo and isFinal', () => {
  it('follows the table for its own payment method', () => {
    const online = make({ paymentMethod: PaymentMethod.ONLINE });
    const cod = make({ paymentMethod: PaymentMethod.COD });

    expect(online.canMoveTo(OrderStatus.CONFIRMED)).toBe(false);
    expect(cod.canMoveTo(OrderStatus.CONFIRMED)).toBe(true);
    expect(online.canMoveTo(OrderStatus.PAYMENT_PROCESSING)).toBe(true);
    expect(cod.canMoveTo(OrderStatus.PAYMENT_PROCESSING)).toBe(false);
    expect(online.canMoveTo(OrderStatus.CANCELLED)).toBe(true);
    expect(online.canMoveTo(OrderStatus.SHIPPING)).toBe(false);
  });

  it('knows a final status', () => {
    const order = make();
    const restore = (status: OrderStatus) =>
      Order.restore({
        id: order.id,
        userId: order.userId,
        idempotencyKey: order.idempotencyKey,
        paymentMethod: order.paymentMethod,
        status,
        version: 3,
        stockReturnPending: false,
        total: order.total,
        shippingAddress: order.shippingAddress,
        items: [...order.items],
        expiresAt: order.expiresAt,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
      });

    expect(restore(OrderStatus.DELIVERED).isFinal).toBe(true);
    expect(restore(OrderStatus.CANCELLED).isFinal).toBe(true);
    expect(restore(OrderStatus.EXPIRED).isFinal).toBe(true);
    expect(restore(OrderStatus.PENDING).isFinal).toBe(false);
    expect(restore(OrderStatus.SHIPPING).isFinal).toBe(false);
    expect(restore(OrderStatus.SHIPPING).version).toBe(3);
  });
});

describe('the outbox events of an order (AC-15)', () => {
  it('order.created carries what the listeners need and nothing personal', () => {
    const order = make({ paymentMethod: PaymentMethod.COD });

    const event = orderCreatedEvent(order);

    expect(event.type).toBe(ORDER_CREATED);
    expect(event.aggregateId).toBe(order.id);
    expect(event.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(event.payload).toEqual({
      orderId: order.id,
      userId: 'user-1',
      paymentMethod: 'COD',
      total: 8179000.5,
      subtotal: 8179000.5,
      discountAmount: 0,
      voucherCode: null,
      expiresAt: '2026-10-11T09:00:00.000Z',
      items: [
        { skuId: 'A', quantity: 2, unitPrice: 3990000 },
        { skuId: 'B', quantity: 1, unitPrice: 199000.5 },
      ],
    });
    const text = JSON.stringify(event);
    expect(text).not.toContain('0912345678');
    expect(text).not.toContain('Bạch Đằng');
    expect(text).not.toContain('Nguyễn');
  });

  it('order.status_changed says who and from where to where', () => {
    const order = make();

    const event = orderStatusChangedEvent(
      order,
      OrderStatus.PENDING,
      OrderStatus.CANCELLED,
    );

    expect(event.type).toBe(ORDER_STATUS_CHANGED);
    expect(event.aggregateId).toBe(order.id);
    expect(event.payload).toEqual({
      orderId: order.id,
      userId: 'user-1',
      from: 'PENDING',
      to: 'CANCELLED',
    });
  });

  it('gives each event its own id', () => {
    const order = make();

    expect(orderCreatedEvent(order).id).not.toBe(orderCreatedEvent(order).id);
  });
});
