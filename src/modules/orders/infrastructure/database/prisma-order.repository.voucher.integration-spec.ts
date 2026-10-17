import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { PrismaService } from '@/core/index.js';
import {
  Order,
  OrderStatus,
  PaymentMethod,
  orderCreatedEvent,
  orderStatusChangedEvent,
  type ShippingAddress,
} from '../../domain/index.js';
import { PrismaOrderRepository } from './prisma-order.repository.js';

/**
 * The voucher side of the order repository, against the real Postgres: the voucher columns, and the
 * flag that `transition` sets in the same UPDATE that closes an order.
 */
describe('PrismaOrderRepository and vouchers (Integration)', () => {
  let prisma: PrismaService;
  let repository: PrismaOrderRepository;

  const USER = 'ord_vrepo_user';
  const VOUCHER = 'ord_vrepo_voucher';
  const LONG_AGO = 3_600_000;

  const address: ShippingAddress = {
    recipientName: 'Nguyễn Văn A',
    phone: '0901234567',
    provinceCode: '01',
    provinceName: 'Thành phố Hà Nội',
    wardCode: '00001',
    wardName: 'Phường Ba Đình',
    street: '12 Đường Liễu Giai',
    label: null,
  };

  const build = (
    options: { voucher?: boolean; paymentMethod?: PaymentMethod } = {},
  ) =>
    Order.create({
      userId: USER,
      idempotencyKey: `key-${randomUUID()}`,
      paymentMethod: options.paymentMethod ?? PaymentMethod.ONLINE,
      shippingAddress: address,
      items: [
        {
          skuId: 'sku-a',
          productName: 'Quần jean',
          thumbnail: null,
          attributes: {},
          unitPrice: 320_000,
          quantity: 1,
        },
      ],
      expiresAt: new Date(Date.now() + 15 * 60_000),
      voucher: options.voucher
        ? { voucherId: VOUCHER, code: 'VRP50K', discountAmount: 50_000 }
        : undefined,
    });

  const place = async (options: Parameters<typeof build>[0] = {}) => {
    const order = build(options);
    await repository.create(order, orderCreatedEvent(order));
    return order;
  };

  const move = (order: Order, from: OrderStatus, to: OrderStatus) =>
    repository.transition(
      order.id,
      from,
      to,
      orderStatusChangedEvent(order, from, to),
    );

  const setColumn = (orderId: string, column: string, agoMs: number) =>
    prisma.$executeRawUnsafe(
      `UPDATE "Order" SET "${column}" = (now() AT TIME ZONE 'UTC') - make_interval(secs => $1) WHERE "id" = $2`,
      agoMs / 1000,
      orderId,
    );

  const clean = async () => {
    await prisma.outboxEvent.deleteMany();
    await prisma.order.deleteMany({ where: { userId: USER } });
  };

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PrismaService, PrismaOrderRepository],
    }).compile();
    prisma = module.get(PrismaService);
    repository = module.get(PrismaOrderRepository);
    await prisma.user.upsert({
      where: { id: USER },
      update: {},
      create: { id: USER },
    });
    await prisma.voucher.deleteMany({ where: { id: VOUCHER } });
    await prisma.voucher.create({
      data: {
        id: VOUCHER,
        code: 'VRP50K',
        name: 'Voucher for the repository test',
        type: 'FIXED_AMOUNT',
        value: 50_000,
        minOrderValue: 0,
        totalLimit: 100,
        perUserLimit: 5,
        startsAt: new Date(Date.now() - 3600_000),
        endsAt: new Date(Date.now() + 3600_000),
      },
    });
  });

  beforeEach(clean);

  afterAll(async () => {
    await clean();
    await prisma.voucher.deleteMany({ where: { id: VOUCHER } });
    await prisma.user.deleteMany({ where: { id: USER } });
    await prisma.$disconnect();
  });

  describe('create', () => {
    it('writes the voucher, the discount and the net total, and reads them back', async () => {
      const order = await place({ voucher: true });

      const found = await repository.findById(order.id);

      expect(found).toMatchObject({
        voucherId: VOUCHER,
        voucherCode: 'VRP50K',
        discountAmount: 50_000,
        voucherReturnPending: false,
        total: 270_000,
      });
      expect(found?.subtotal).toBe(320_000);
    });

    it('an order without a voucher keeps null, 0 and false', async () => {
      const order = await place();

      expect(await repository.findById(order.id)).toMatchObject({
        voucherId: null,
        voucherCode: null,
        discountAmount: 0,
        voucherReturnPending: false,
        total: 320_000,
      });
    });

    it('writes the discount in the event of the same transaction', async () => {
      const order = await place({ voucher: true });

      const event = await prisma.outboxEvent.findFirstOrThrow({
        where: { aggregateId: order.id },
      });

      expect(event.payload).toMatchObject({
        total: 270_000,
        subtotal: 320_000,
        discountAmount: 50_000,
        voucherCode: 'VRP50K',
      });
    });

    it('writes nothing when the voucher does not exist (the foreign key)', async () => {
      const order = Order.create({
        ...({
          userId: USER,
          idempotencyKey: `key-${randomUUID()}`,
          paymentMethod: PaymentMethod.ONLINE,
          shippingAddress: address,
          items: [
            {
              skuId: 'sku-a',
              productName: 'Quần jean',
              thumbnail: null,
              attributes: {},
              unitPrice: 320_000,
              quantity: 1,
            },
          ],
          expiresAt: new Date(Date.now() + 60_000),
        } as const),
        voucher: { voucherId: 'no-such-voucher', code: 'X', discountAmount: 1 },
      });

      await expect(
        repository.create(order, orderCreatedEvent(order)),
      ).rejects.toBeDefined();

      expect(await prisma.order.count({ where: { userId: USER } })).toBe(0);
      expect(await prisma.outboxEvent.count()).toBe(0);
    });
  });

  describe('transition sets the "voucher use still to give back" flag in the same step (AC-27)', () => {
    it.each([
      ['PENDING', 'CANCELLED'],
      ['PENDING', 'EXPIRED'],
    ] as const)(
      'an order with a voucher going %s to %s gets the flag',
      async (from, to) => {
        const order = await place({ voucher: true });

        const moved = await move(order, OrderStatus[from], OrderStatus[to]);

        expect(moved).toMatchObject({ status: to, voucherReturnPending: true });
        expect(
          (await repository.findById(order.id))?.voucherReturnPending,
        ).toBe(true);
      },
    );

    it('a confirmed order cancelled gets the flag, with the stock flag set too', async () => {
      const order = await place({
        voucher: true,
        paymentMethod: PaymentMethod.COD,
      });
      await move(order, OrderStatus.PENDING, OrderStatus.CONFIRMED);

      const moved = await repository.transition(
        order.id,
        OrderStatus.CONFIRMED,
        OrderStatus.CANCELLED,
        orderStatusChangedEvent(
          order,
          OrderStatus.CONFIRMED,
          OrderStatus.CANCELLED,
        ),
        { stockReturnPending: true },
      );

      expect(moved).toMatchObject({
        status: 'CANCELLED',
        stockReturnPending: true,
        voucherReturnPending: true,
      });
    });

    it('an order that was being paid and expires gets the flag', async () => {
      const order = await place({ voucher: true });
      await move(order, OrderStatus.PENDING, OrderStatus.PAYMENT_PROCESSING);

      const moved = await move(
        order,
        OrderStatus.PAYMENT_PROCESSING,
        OrderStatus.EXPIRED,
      );

      expect(moved?.voucherReturnPending).toBe(true);
    });

    it.each([
      [OrderStatus.PENDING, OrderStatus.CONFIRMED, PaymentMethod.COD],
      [
        OrderStatus.PENDING,
        OrderStatus.PAYMENT_PROCESSING,
        PaymentMethod.ONLINE,
      ],
    ] as const)(
      'moves that do not close the order (%s to %s) never set it',
      async (from, to, paymentMethod) => {
        const order = await place({ voucher: true, paymentMethod });

        const moved = await move(order, from, to);

        expect(moved?.voucherReturnPending).toBe(false);
      },
    );

    it('shipping and delivering never set it', async () => {
      const order = await place({
        voucher: true,
        paymentMethod: PaymentMethod.COD,
      });
      await move(order, OrderStatus.PENDING, OrderStatus.CONFIRMED);
      await move(order, OrderStatus.CONFIRMED, OrderStatus.SHIPPING);

      const delivered = await move(
        order,
        OrderStatus.SHIPPING,
        OrderStatus.DELIVERED,
      );

      expect(delivered?.voucherReturnPending).toBe(false);
    });

    it('an order without a voucher never gets it, however it closes', async () => {
      const cancelled = await place();
      const expired = await place();

      const a = await move(
        cancelled,
        OrderStatus.PENDING,
        OrderStatus.CANCELLED,
      );
      const b = await move(expired, OrderStatus.PENDING, OrderStatus.EXPIRED);

      expect(a?.voucherReturnPending).toBe(false);
      expect(b?.voucherReturnPending).toBe(false);
    });

    it('a cancel and an expiry that reach the order together: one wins, and the flag is set once', async () => {
      const order = await place({ voucher: true });

      const results = await Promise.all([
        move(order, OrderStatus.PENDING, OrderStatus.CANCELLED),
        move(order, OrderStatus.PENDING, OrderStatus.EXPIRED),
      ]);

      expect(results.filter((r) => r !== null)).toHaveLength(1);
      expect((await repository.findById(order.id))?.voucherReturnPending).toBe(
        true,
      );
    });

    it('a move that loses changes nothing, the flag included', async () => {
      const order = await place({ voucher: true });
      await move(order, OrderStatus.PENDING, OrderStatus.CANCELLED);
      await repository.clearVoucherReturnPending(order.id);

      const late = await move(order, OrderStatus.PENDING, OrderStatus.EXPIRED);

      expect(late).toBeNull();
      expect((await repository.findById(order.id))?.voucherReturnPending).toBe(
        false,
      );
    });
  });

  describe('findVoucherReturnPendingIds and clearVoucherReturnPending', () => {
    it('finds closed orders with the flag that were last changed a while ago, and no others', async () => {
      const stuck = await place({ voucher: true });
      const justNow = await place({ voucher: true });
      const open = await place({ voucher: true });
      const plain = await place();
      await move(stuck, OrderStatus.PENDING, OrderStatus.CANCELLED);
      await move(justNow, OrderStatus.PENDING, OrderStatus.EXPIRED);
      await move(plain, OrderStatus.PENDING, OrderStatus.CANCELLED);
      await setColumn(stuck.id, 'updatedAt', LONG_AGO);
      await setColumn(plain.id, 'updatedAt', LONG_AGO);
      await setColumn(open.id, 'updatedAt', LONG_AGO);

      expect(await repository.findVoucherReturnPendingIds(30, 100)).toEqual([
        stuck.id,
      ]);
    });

    it('respects the limit and takes the oldest first', async () => {
      const first = await place({ voucher: true });
      const second = await place({ voucher: true });
      for (const order of [first, second]) {
        await move(order, OrderStatus.PENDING, OrderStatus.CANCELLED);
      }
      await setColumn(first.id, 'updatedAt', LONG_AGO * 2);
      await setColumn(second.id, 'updatedAt', LONG_AGO);

      expect(await repository.findVoucherReturnPendingIds(30, 1)).toEqual([
        first.id,
      ]);
    });

    it('clearing takes the flag off, the order no longer shows up, and clearing again does nothing', async () => {
      const order = await place({ voucher: true });
      await move(order, OrderStatus.PENDING, OrderStatus.CANCELLED);
      await setColumn(order.id, 'updatedAt', LONG_AGO);
      expect(await repository.findVoucherReturnPendingIds(30, 100)).toEqual([
        order.id,
      ]);

      await repository.clearVoucherReturnPending(order.id);
      await repository.clearVoucherReturnPending(order.id);

      expect((await repository.findById(order.id))?.voucherReturnPending).toBe(
        false,
      );
      expect(await repository.findVoucherReturnPendingIds(30, 100)).toEqual([]);
    });
  });
});
