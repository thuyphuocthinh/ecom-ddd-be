import { vi } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import request from 'supertest';
import { randomUUID } from 'crypto';
import { ClsService } from 'nestjs-cls';
import { AppModule } from './../src/app.module.js';
import {
  PrismaService,
  AllExceptionsFilter,
  ResponseInterceptor,
  RedisService,
  CACHE,
} from './../src/core/index.js';
import { SessionIssuer } from './../src/modules/auth/application/index.js';
import {
  ExpireDueOrdersCommand,
  ReturnVouchersForClosedOrdersCommand,
} from './../src/modules/orders/application/index.js';
import {
  OrderDomainException,
  type IOrderRepository,
} from './../src/modules/orders/domain/index.js';
import { OrderErrorCodes } from './../src/core/index.js';
import { OutboxPublisher } from './../src/modules/orders/infrastructure/index.js';
import { ordersConfig } from './../src/modules/orders/orders.config.js';
import { PAYMENT_GATEWAY } from './../src/modules/payments/domain/index.js';
import { FakePaymentGateway } from './../src/modules/payments/infrastructure/index.js';
import { ReturnVoucherUseCommand } from './../src/modules/vouchers/application/index.js';
import { vouchersConfig } from './../src/modules/vouchers/vouchers.config.js';

const API = '/api/v1';
const ORDERS = `${API}/orders`;
const CLIENT = { ip: '203.0.113.7', userAgent: 'e2e' };
const KEYS = CACHE.VOUCHER.KEYS;

/**
 * Placing, cancelling and expiring orders with a voucher, through the whole application (HTTP,
 * Postgres, Redis). The luck of the draw on the last uses and the rebuild of the counters are
 * tested in src/modules/vouchers; this is the order's side of it.
 */
describe('Orders with a voucher (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let issuer: SessionIssuer;
  let commands: CommandBus;
  let publisher: OutboxPublisher;
  let gateway: FakePaymentGateway;

  const http = () => request(app.getHttpServer());
  const authed = (token: string) => ({ Authorization: `Bearer ${token}` });

  const makeUser = async () => {
    const id = randomUUID();
    await prisma.user.create({ data: { id } });
    const addressId = randomUUID();
    await prisma.address.create({
      data: {
        id: addressId,
        userId: id,
        recipientName: 'Nguyễn Văn A',
        phone: '0901234567',
        provinceCode: '97',
        provinceName: 'Tỉnh Thử Nghiệm',
        wardCode: '97001',
        wardName: 'Phường Thử Nghiệm',
        street: '12 Đường Thử',
        label: 'Nhà',
      },
    });
    const { accessToken } = await issuer.start(
      { id, role: 'CUSTOMER', status: 'ACTIVE' },
      CLIENT,
    );
    return { id, token: accessToken, addressId };
  };
  type TestUser = Awaited<ReturnType<typeof makeUser>>;

  const inCart = (user: TestUser, skuId: string, quantity = 1) =>
    http()
      .post(`${API}/cart/items`)
      .set(authed(user.token))
      .send({ skuId, quantity })
      .expect(201);
  const place = (
    user: TestUser,
    paymentMethod: 'ONLINE' | 'COD' = 'COD',
    voucherCode?: string,
    key = `key-${randomUUID()}`,
  ) =>
    http()
      .post(ORDERS)
      .set(authed(user.token))
      .set('Idempotency-Key', key)
      .send({
        addressId: user.addressId,
        paymentMethod,
        ...(voucherCode === undefined ? {} : { voucherCode }),
      });
  const cancel = (user: TestUser, id: string) =>
    http().post(`${ORDERS}/${id}/cancel`).set(authed(user.token));
  /**
   * What can be sold now: the number in Redis, or, while Redis has no number for the SKU yet (it
   * is only made when the SKU is first needed), what Postgres says.
   */
  const available = async (skuId: string) => {
    const inRedis = await redis
      .getClient()
      .get(CACHE.INVENTORY.KEYS.AVAILABLE(skuId));
    if (inRedis !== null) return Number(inRedis);
    const stock = await prisma.skuStock.findUniqueOrThrow({ where: { skuId } });
    const held = await prisma.reservation.aggregate({
      where: { skuId, status: 'RESERVED' },
      _sum: { qty: true },
    });
    return stock.onHand - (held._sum.qty ?? 0);
  };
  const used = async (voucherId: string) => {
    const value = await redis.getClient().get(KEYS.USED(voucherId));
    return value === null ? null : Number(value);
  };
  const orderRow = (id: string) =>
    prisma.order.findUniqueOrThrow({ where: { id } });

  const voucher = (
    id: string,
    code: string,
    overrides: Record<string, unknown> = {},
  ) =>
    prisma.voucher.create({
      data: {
        id,
        code,
        name: `Voucher ${code}`,
        type: 'FIXED_AMOUNT',
        value: 50_000,
        minOrderValue: 200_000,
        totalLimit: 100,
        perUserLimit: 1,
        startsAt: new Date(Date.now() - 3600_000),
        endsAt: new Date(Date.now() + 86_400_000),
        ...overrides,
      },
    });

  /** Makes an order look old enough for the sweeps (they leave very recent orders alone). */
  const makeOld = (orderId: string) =>
    prisma.$executeRaw`UPDATE "Order" SET "updatedAt" = now() - interval '5 minutes' WHERE "id" = ${orderId}`;

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ordersConfig.KEY)
      .useValue({
        outboxIntervalMs: 0,
        outboxBatchSize: 50,
        maintenanceIntervalSeconds: 0,
      })
      .overrideProvider(vouchersConfig.KEY)
      .useValue({ maintenanceIntervalSeconds: 0, takeGraceSeconds: 1 })
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter(app.get(ClsService)));
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.setGlobalPrefix(API.replace('/', ''));
    await app.init();
    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    issuer = app.get(SessionIssuer);
    commands = app.get(CommandBus);
    publisher = app.get(OutboxPublisher);
    gateway = app.get<FakePaymentGateway>(PAYMENT_GATEWAY);

    await prisma.province.upsert({
      where: { code: '97' },
      update: {},
      create: { code: '97', name: 'Tỉnh Thử Nghiệm', type: 'PROVINCE' },
    });
    await prisma.ward.upsert({
      where: { code: '97001' },
      update: {},
      create: {
        code: '97001',
        provinceCode: '97',
        name: 'Phường Thử Nghiệm',
        type: 'WARD',
      },
    });
  });

  const clear = async () => {
    await redis.getClient().flushdb();
    await prisma.outboxEvent.deleteMany();
    await prisma.payment.deleteMany();
    await prisma.order.deleteMany();
    await prisma.voucher.deleteMany();
    await prisma.reservation.deleteMany();
    await prisma.skuStock.deleteMany();
    await prisma.sku.deleteMany();
    await prisma.product.deleteMany();
    await prisma.category.deleteMany();
    await prisma.address.deleteMany();
    await prisma.session.deleteMany();
    await prisma.userCredential.deleteMany();
    await prisma.user.deleteMany();
  };

  beforeEach(async () => {
    vi.restoreAllMocks();
    await clear();
    await prisma.category.create({
      data: { id: 'v_cat', name: 'C', path: '/v_cat/' },
    });
    await prisma.product.create({
      data: {
        id: 'V_P',
        categoryId: 'v_cat',
        name: 'AirPods',
        status: 'PUBLISHED',
      },
    });
    for (const [id, price, stock] of [
      ['V_S1', 320_000, 1000],
      ['V_CHEAP', 100, 10],
    ] as const) {
      await prisma.sku.create({
        data: {
          id,
          productId: 'V_P',
          price,
          attributes: { color: id },
          skuCode: `${id}-C`,
        },
      });
      await prisma.skuStock.create({ data: { skuId: id, onHand: stock } });
    }
    await voucher('v_50k', 'GIAM50K');
  });

  afterAll(async () => {
    await clear();
    await prisma.ward.deleteMany({ where: { code: '97001' } });
    await prisma.province.deleteMany({ where: { code: '97' } });
    await app.close();
  });

  // ── AC-24: placing an order with a voucher ────────────────────────────────

  describe('placing an order with a voucher (AC-24)', () => {
    it('takes the discount off the total, keeps the lines as they are and uses one of the voucher', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1); // 320.000

      const res = await place(user, 'COD', ' giam50k ').expect(201);

      const order = res.body.data;
      expect(order).toMatchObject({
        status: 'CONFIRMED',
        subtotal: 320_000,
        discountAmount: 50_000,
        voucherCode: 'GIAM50K',
        total: 270_000,
      });
      // The discount is not spread over the lines
      expect(order.items).toEqual([
        expect.objectContaining({
          skuId: 'V_S1',
          unitPrice: 320_000,
          lineTotal: 320_000,
        }),
      ]);
      const row = await orderRow(order.id);
      expect(row).toMatchObject({
        voucherId: 'v_50k',
        voucherCode: 'GIAM50K',
        voucherReturnPending: false,
      });
      expect(Number(row.discountAmount)).toBe(50_000);
      expect(Number(row.total)).toBe(270_000);
      expect(await used('v_50k')).toBe(1);
      expect(
        Number(
          await redis.getClient().get(KEYS.USED_BY_USER('v_50k', user.id)),
        ),
      ).toBe(1);
    });

    it('an online order waits for payment and is charged the discounted total', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);

      const res = await place(user, 'ONLINE', 'GIAM50K').expect(201);
      expect(res.body.data).toMatchObject({
        status: 'PENDING',
        total: 270_000,
      });

      const payment = await http()
        .post(`${ORDERS}/${res.body.data.id}/payments`)
        .set(authed(user.token))
        .set('Idempotency-Key', `pay-${randomUUID()}`)
        .expect(201);
      // The customer pays what the order says, not the goods before the voucher
      expect(payment.body.data.amount).toBe(270_000);
    });

    it('takes a percentage with a cap', async () => {
      await voucher('v_pct', 'SALE10', {
        type: 'PERCENTAGE',
        value: 10,
        maxDiscount: 100_000,
        minOrderValue: 0,
        perUserLimit: 3,
      });
      const user = await makeUser();
      await inCart(user, 'V_S1', 5); // 1.600.000: 10% is 160.000, the cap is 100.000

      const res = await place(user, 'COD', 'SALE10').expect(201);

      expect(res.body.data).toMatchObject({
        subtotal: 1_600_000,
        discountAmount: 100_000,
        total: 1_500_000,
      });
    });

    it('without a code nothing changes and the vouchers are not touched', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);

      const res = await place(user, 'COD').expect(201);

      expect(res.body.data).toMatchObject({
        subtotal: 320_000,
        discountAmount: 0,
        voucherCode: null,
        total: 320_000,
      });
      expect(await used('v_50k')).toBeNull();
      expect(await orderRow(res.body.data.id)).toMatchObject({
        voucherId: null,
        voucherReturnPending: false,
      });
    });

    it('an empty code means no voucher', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);

      const res = await place(user, 'COD', '').expect(201);

      expect(res.body.data).toMatchObject({
        voucherCode: null,
        total: 320_000,
      });
    });

    it('editing or switching off the voucher afterwards does not change the order', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      const id = (await place(user, 'COD', 'GIAM50K').expect(201)).body.data.id;

      await prisma.voucher.update({
        where: { id: 'v_50k' },
        data: { value: 10_000, active: false },
      });

      const seen = await http()
        .get(`${ORDERS}/${id}`)
        .set(authed(user.token))
        .expect(200);
      expect(seen.body.data).toMatchObject({
        discountAmount: 50_000,
        total: 270_000,
        voucherCode: 'GIAM50K',
      });
    });
  });

  // ── AC-25: sent again, and at the same time ───────────────────────────────

  describe('a request sent again, and at the same time (AC-25)', () => {
    it('the same key again gives the same order and takes no second use, even when the voucher is used up by now', async () => {
      await prisma.voucher.update({
        where: { id: 'v_50k' },
        data: { totalLimit: 1 },
      });
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      const first = await place(user, 'COD', 'GIAM50K', 'same-key-0001').expect(
        201,
      );

      // The voucher is used up now, and the cart is empty: the answer is still the first order
      const again = await place(user, 'COD', 'GIAM50K', 'same-key-0001').expect(
        200,
      );
      // Bẫy 1 (200Lab Bài 05): Tái sử dụng key với tham số khác (bỏ voucherCode) phải bị từ chối 422 ORD-007
      const noCode = await place(
        user,
        'COD',
        undefined,
        'same-key-0001',
      ).expect(422);

      expect(again.headers['idempotency-replayed']).toBe('true');
      expect(again.body.data.id).toBe(first.body.data.id);
      expect(noCode.body.code).toBe(
        OrderErrorCodes.IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PARAMS.code,
      );
      expect(await used('v_50k')).toBe(1);
      expect(await prisma.order.count()).toBe(1);
    });

    it('5 requests with the same key and the same code: one order and one use', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);

      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          place(user, 'COD', 'GIAM50K', 'same-key-0002'),
        ),
      );

      expect(results.map((r) => r.status).sort()).toEqual([
        200, 200, 200, 200, 201,
      ]);
      expect(await prisma.order.count()).toBe(1);
      expect(await used('v_50k')).toBe(1);
    });

    it('writing the order fails for a moment: the stock and the use stay held, and sending it again places it with ONE use', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      const orders = app.get<IOrderRepository>('IOrderRepository');
      vi.spyOn(orders, 'create').mockRejectedValueOnce(
        new Error('connection lost'),
      );

      await place(user, 'COD', 'GIAM50K', 'retry-key-0001').expect(500);

      expect(await prisma.order.count()).toBe(0);
      expect(await available('V_S1')).toBe(999); // still held for this order
      expect(await used('v_50k')).toBe(1); // and so is the use

      const again = await place(
        user,
        'COD',
        'GIAM50K',
        'retry-key-0001',
      ).expect(201);

      expect(again.body.data).toMatchObject({
        total: 270_000,
        status: 'CONFIRMED',
      });
      expect(await available('V_S1')).toBe(999); // not held twice
      expect(await used('v_50k')).toBe(1); // not used twice
    });

    it('an order that is refused for good gives back the stock AND the use at once', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      const orders = app.get<IOrderRepository>('IOrderRepository');
      vi.spyOn(orders, 'create').mockRejectedValueOnce(
        new OrderDomainException(OrderErrorCodes.DOMAIN_EXCEPTION, {
          reason: 'not acceptable',
        }),
      );

      await place(user, 'COD', 'GIAM50K').expect(400);

      expect(await available('V_S1')).toBe(1000);
      expect(await used('v_50k')).toBe(0);
      expect(await redis.getClient().keys(`${KEYS.TAKEN('*')}`)).toEqual([]);
      expect(await prisma.order.count()).toBe(0);
    });
  });

  // ── AC-26: a voucher that cannot be used leaves nothing behind ────────────

  describe('a voucher that cannot be used leaves nothing behind (AC-26)', () => {
    const leftNothing = async (user: TestUser) => {
      expect(await prisma.order.count()).toBe(0);
      expect(await available('V_S1')).toBe(1000);
      const cart = await http()
        .get(`${API}/cart`)
        .set(authed(user.token))
        .expect(200);
      expect(cart.body.data.items).toHaveLength(1);
    };

    it.each([
      ['no such code', 'NOPE', 404, 'VOU-001'],
      ['a switched-off voucher', 'OFF', 409, 'VOU-002'],
      ['goods below the minimum', 'BIG', 409, 'VOU-003'],
    ])(
      '%s: %i %s, nothing held or written',
      async (_name, code, status, errorCode) => {
        await voucher('v_off', 'OFF', { active: false });
        await voucher('v_big', 'BIG', { minOrderValue: 900_000 });
        const user = await makeUser();
        await inCart(user, 'V_S1', 1);

        const res = await place(user, 'COD', code).expect(status);

        expect(res.body.code).toBe(errorCode);
        await leftNothing(user);
      },
    );

    it('a voucher that is used up, or that this person has used up: VOU-004 and VOU-005', async () => {
      await prisma.voucher.update({
        where: { id: 'v_50k' },
        data: { totalLimit: 1 },
      });
      const first = await makeUser();
      await inCart(first, 'V_S1', 1);
      await place(first, 'COD', 'GIAM50K').expect(201);

      const second = await makeUser();
      await inCart(second, 'V_S1', 1);
      const usedUp = await place(second, 'COD', 'GIAM50K').expect(409);
      expect(usedUp.body.code).toBe('VOU-004');

      await prisma.voucher.update({
        where: { id: 'v_50k' },
        data: { totalLimit: 10 },
      });
      await inCart(first, 'V_S1', 1);
      const mine = await place(first, 'COD', 'GIAM50K').expect(409);
      expect(mine.body.code).toBe('VOU-005');
      expect(await prisma.order.count()).toBe(1);
    });

    it('the last use taken by somebody else between the check and the take: VOU-004 and the stock goes back at once', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      // Somebody else takes the last use right as this order tries to
      const original = commands.execute.bind(commands);
      vi.spyOn(commands, 'execute').mockImplementation(
        async (command: object) => {
          if (command.constructor.name === 'RedeemVoucherCommand') {
            await redis.getClient().set(KEYS.USED('v_50k'), '100');
          }
          return original(command as never);
        },
      );

      const res = await place(user, 'COD', 'GIAM50K').expect(409);

      expect(res.body.code).toBe('VOU-004');
      await leftNothing(user);
    });

    it('Redis of the vouchers is out: 503 VOU-007, and the held stock stays for the request sent again', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      const original = commands.execute.bind(commands);
      let broke = true;
      vi.spyOn(commands, 'execute').mockImplementation(
        async (command: object) => {
          if (broke && command.constructor.name === 'RedeemVoucherCommand') {
            broke = false;
            const { VoucherDomainException } =
              await import('./../src/modules/vouchers/domain/index.js');
            const { VoucherErrorCodes } =
              await import('./../src/core/index.js');
            throw new VoucherDomainException(VoucherErrorCodes.UNAVAILABLE);
          }
          return original(command as never);
        },
      );

      const res = await place(user, 'COD', 'GIAM50K', 'out-key-0001').expect(
        503,
      );
      expect(res.body.code).toBe('VOU-007');
      expect(await prisma.order.count()).toBe(0);
      expect(await available('V_S1')).toBe(999);

      await place(user, 'COD', 'GIAM50K', 'out-key-0001').expect(201);
      expect(await available('V_S1')).toBe(999);
      expect(await used('v_50k')).toBe(1);
    });

    it('200 people go for a voucher of 10 uses: exactly 10 orders, 190 get VOU-004, the stock of the 190 is given back', async () => {
      await prisma.voucher.update({
        where: { id: 'v_50k' },
        data: { totalLimit: 10, perUserLimit: 1 },
      });
      const users = await Promise.all(
        Array.from({ length: 200 }, () => makeUser()),
      );
      for (const user of users) await inCart(user, 'V_S1', 1);

      const results = await Promise.all(
        users.map((user, i) =>
          place(user, i % 2 === 0 ? 'ONLINE' : 'COD', 'GIAM50K'),
        ),
      );

      expect(results.filter((r) => r.status === 201)).toHaveLength(10);
      const lost = results.filter((r) => r.status === 409);
      expect(lost).toHaveLength(190);
      for (const r of lost) expect(r.body.code).toBe('VOU-004');
      expect(results.filter((r) => r.status >= 500)).toHaveLength(0);

      expect(await used('v_50k')).toBe(10);
      expect(await prisma.order.count({ where: { voucherId: 'v_50k' } })).toBe(
        10,
      );
      // Stock: only the 10 orders hold or took units, and Redis agrees with Postgres
      // The 10 orders hold or took their units; the other 190 gave theirs back
      expect(
        await prisma.reservation.count({
          where: { status: { in: ['RESERVED', 'CONFIRMED'] } },
        }),
      ).toBe(10);
      expect(
        await prisma.reservation.count({ where: { status: 'RELEASED' } }),
      ).toBe(190);
      const stock = await prisma.skuStock.findUniqueOrThrow({
        where: { skuId: 'V_S1' },
      });
      const heldNow = await prisma.reservation.aggregate({
        where: { skuId: 'V_S1', status: 'RESERVED' },
        _sum: { qty: true },
      });
      expect(await available('V_S1')).toBe(
        stock.onHand - (heldNow._sum.qty ?? 0),
      );
    }, 120_000);
  });

  // ── AC-27: closing an order gives the use back ────────────────────────────

  describe('closing an order gives the use back (AC-27)', () => {
    it('a customer cancels a pending order: the use comes back and the flag is cleared', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      const id = (await place(user, 'ONLINE', 'GIAM50K').expect(201)).body.data
        .id;
      expect(await used('v_50k')).toBe(1);

      await cancel(user, id).expect(200);

      expect(await used('v_50k')).toBe(0);
      expect((await orderRow(id)).voucherReturnPending).toBe(false);
      // The same person can use the voucher again, and so can somebody else
      await inCart(user, 'V_S1', 1);
      await place(user, 'COD', 'GIAM50K').expect(201);
    });

    it('a customer cancels a confirmed cash-on-delivery order: the use comes back too', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      const id = (await place(user, 'COD', 'GIAM50K').expect(201)).body.data.id;

      await cancel(user, id).expect(200);

      expect(await used('v_50k')).toBe(0);
      expect((await orderRow(id)).voucherReturnPending).toBe(false);
    });

    it('an order without a voucher never gets the flag and never calls the vouchers', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      const id = (await place(user, 'ONLINE').expect(201)).body.data.id;
      const spy = vi.spyOn(commands, 'execute');

      await cancel(user, id).expect(200);

      expect((await orderRow(id)).voucherReturnPending).toBe(false);
      expect(
        spy.mock.calls.filter(([c]) => c instanceof ReturnVoucherUseCommand),
      ).toHaveLength(0);
    });

    it('an unpaid online order that runs out of time gives the use back', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      const id = (await place(user, 'ONLINE', 'GIAM50K').expect(201)).body.data
        .id;
      await prisma.order.update({
        where: { id },
        data: { expiresAt: new Date(Date.now() - 3_600_000) },
      });

      await commands.execute(new ExpireDueOrdersCommand());

      expect((await orderRow(id)).status).toBe('EXPIRED');
      expect(await used('v_50k')).toBe(0);
      expect((await orderRow(id)).voucherReturnPending).toBe(false);
    });

    it('giving the use back fails: the order is still cancelled, the flag stays on and the sweep finishes the job once', async () => {
      const first = await makeUser();
      const second = await makeUser();
      await inCart(first, 'V_S1', 1);
      await inCart(second, 'V_S1', 1);
      const id = (await place(first, 'ONLINE', 'GIAM50K').expect(201)).body.data
        .id;
      await place(second, 'ONLINE', 'GIAM50K').expect(201);
      expect(await used('v_50k')).toBe(2);

      const original = commands.execute.bind(commands);
      const spy = vi
        .spyOn(commands, 'execute')
        .mockImplementation((command: object) =>
          command instanceof ReturnVoucherUseCommand
            ? Promise.reject(new Error('vouchers are down'))
            : original(command as never),
        );
      const res = await cancel(first, id).expect(200);
      spy.mockRestore();

      expect(res.body.data.status).toBe('CANCELLED');
      expect((await orderRow(id)).voucherReturnPending).toBe(true);
      expect(await used('v_50k')).toBe(2); // not given back yet

      // Too recent for the sweep: left to the request that may still be working
      await commands.execute(new ReturnVouchersForClosedOrdersCommand());
      expect(await used('v_50k')).toBe(2);

      await makeOld(id);
      const rounds = await Promise.all(
        Array.from({ length: 3 }, () =>
          commands.execute(new ReturnVouchersForClosedOrdersCommand()),
        ),
      );
      expect(rounds.length).toBe(3);
      await commands.execute(new ReturnVouchersForClosedOrdersCommand());

      // Given back exactly once: the other order still counts
      expect(await used('v_50k')).toBe(1);
      expect((await orderRow(id)).voucherReturnPending).toBe(false);
    });

    it('a cancel and the expiry sweep reach the same order together: one wins and the use goes back once', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      const id = (await place(user, 'ONLINE', 'GIAM50K').expect(201)).body.data
        .id;
      await prisma.order.update({
        where: { id },
        data: { expiresAt: new Date(Date.now() - 3_600_000) },
      });

      await Promise.all([
        cancel(user, id),
        commands.execute(new ExpireDueOrdersCommand()),
      ]);

      expect(['CANCELLED', 'EXPIRED']).toContain((await orderRow(id)).status);
      expect(await used('v_50k')).toBe(0);
      expect((await orderRow(id)).voucherReturnPending).toBe(false);
    });

    it('a delivered order keeps its use for good', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      const id = (await place(user, 'COD', 'GIAM50K').expect(201)).body.data.id;
      await prisma.order.update({
        where: { id },
        data: { status: 'DELIVERED' },
      });

      await cancel(user, id).expect(409);
      await commands.execute(new ReturnVouchersForClosedOrdersCommand());

      expect(await used('v_50k')).toBe(1);
    });
  });

  // ── AC-28: events, and the database protects itself ───────────────────────

  describe('events and the database (AC-28)', () => {
    it('order.created carries the discount and the code, and no address or phone', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      await place(user, 'ONLINE', 'GIAM50K').expect(201);

      const event = await prisma.outboxEvent.findFirstOrThrow({
        where: { type: 'order.created' },
      });

      expect(event.payload).toMatchObject({
        total: 270_000,
        subtotal: 320_000,
        discountAmount: 50_000,
        voucherCode: 'GIAM50K',
      });
      expect(JSON.stringify(event.payload)).not.toContain('0901234567');
      expect(JSON.stringify(event.payload)).not.toContain('Đường Thử');
    });

    it('an order without a voucher says so in order.created', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      await place(user, 'ONLINE').expect(201);

      const event = await prisma.outboxEvent.findFirstOrThrow({
        where: { type: 'order.created' },
      });

      expect(event.payload).toMatchObject({
        total: 320_000,
        subtotal: 320_000,
        discountAmount: 0,
        voucherCode: null,
      });
    });

    it('an online order paid and then cancelled is refunded what was paid, the discounted total, and the use goes back', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      const id = (await place(user, 'ONLINE', 'GIAM50K').expect(201)).body.data
        .id;
      const started = await http()
        .post(`${ORDERS}/${id}/payments`)
        .set(authed(user.token))
        .set('Idempotency-Key', `pay-${randomUUID()}`)
        .expect(201);
      await http()
        .post(`${API}${started.body.data.payUrl}/pay`)
        .set(authed(user.token))
        .send({})
        .expect(200);
      expect((await orderRow(id)).status).toBe('CONFIRMED');

      await cancel(user, id).expect(200);
      await publisher.runOnce();

      const [payment] = await prisma.payment.findMany({
        where: { orderId: id },
      });
      expect(payment.status).toBe('REFUNDED');
      // What the customer paid is what comes back: the voucher is not taken back from them
      expect(Number(payment.paidAmount)).toBe(270_000);
      expect(gateway.refundCount).toBe(1);
      expect(await used('v_50k')).toBe(0);
    });

    it('the database refuses a voucher on an order that is not consistent', async () => {
      const user = await makeUser();
      await inCart(user, 'V_S1', 1);
      const id = (await place(user, 'ONLINE', 'GIAM50K').expect(201)).body.data
        .id;
      const refuses = async (sql: string) => {
        await expect(
          prisma.$executeRawUnsafe(sql.replace('$ID', id)),
        ).rejects.toBeDefined();
      };

      // a voucher with no discount, a discount with no voucher, a voucher without its code, a
      // negative discount, and a "use to give back" flag on an order that has no voucher
      await refuses(
        `UPDATE "Order" SET "discountAmount" = 0 WHERE "id" = '$ID'`,
      );
      await refuses(
        `UPDATE "Order" SET "voucherId" = NULL, "voucherCode" = NULL WHERE "id" = '$ID'`,
      );
      await refuses(
        `UPDATE "Order" SET "voucherCode" = NULL WHERE "id" = '$ID'`,
      );
      await refuses(
        `UPDATE "Order" SET "discountAmount" = -1 WHERE "id" = '$ID'`,
      );
      await refuses(
        `UPDATE "Order" SET "voucherId" = NULL, "voucherCode" = NULL, "discountAmount" = 0, "voucherReturnPending" = true WHERE "id" = '$ID'`,
      );
      expect(await orderRow(id)).toMatchObject({ voucherId: 'v_50k' });
    });
  });
});
