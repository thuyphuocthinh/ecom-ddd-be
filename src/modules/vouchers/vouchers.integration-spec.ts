import { vi } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import {
  CommandBus,
  CqrsModule,
  IQueryHandler,
  QueryBus,
  QueryHandler,
} from '@nestjs/cqrs';
import {
  CACHE,
  DatabaseModule,
  LockModule,
  PrismaService,
  RedisModule,
  RedisService,
  VoucherErrorCodes,
} from '@/core/index.js';
import { GetCartQuery } from '../cart/application/index.js';
import {
  CheckVoucherHandler,
  CheckVoucherQuery,
  ListVouchersHandler,
  ListVouchersQuery,
  PreviewVoucherHandler,
  PreviewVoucherQuery,
  RedeemVoucherCommand,
  RedeemVoucherHandler,
  RepairLeakedVoucherTakesCommand,
  RepairLeakedVoucherTakesHandler,
  ReturnVoucherUseCommand,
  ReturnVoucherUseHandler,
  UndoVoucherTakeCommand,
  UndoVoucherTakeHandler,
  VoucherChecker,
  VoucherUsageReader,
  VoucherUsageRebuilder,
  type RedeemVoucherResult,
  type VoucherListItem,
  type VoucherPreview,
} from './application/index.js';
import {
  PrismaVoucherRepository,
  RedisVoucherUsageStore,
} from './infrastructure/index.js';
import { vouchersConfig } from './vouchers.config.js';

// The cart is another module's business: its answer is set by each test
let cartSubtotal = 320_000;
let cartLineCount = 1;
@QueryHandler(GetCartQuery)
class FakeGetCartHandler implements IQueryHandler<GetCartQuery> {
  execute() {
    return Promise.resolve({
      items: [],
      subtotal: cartSubtotal,
      lineCount: cartLineCount,
      quantityCount: cartLineCount,
    });
  }
}

const KEYS = CACHE.VOUCHER.KEYS;
const FIFTY_K = 'vit_voucher_50k';
const TEN_PERCENT = 'vit_voucher_10pct';

/**
 * The vouchers with the REAL Postgres and Redis behind them, through the command and query buses.
 * Only the HTTP layer and the cart are left out. Orders are written straight to the table because
 * the order module writes them in real life and this module only counts them.
 */
describe('Vouchers with the real Postgres and Redis (Integration)', () => {
  let module: TestingModule;
  let prisma: PrismaService;
  let redis: ReturnType<RedisService['getClient']>;
  let commands: CommandBus;
  let queries: QueryBus;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        DatabaseModule,
        RedisModule,
        LockModule,
        CqrsModule,
      ],
      providers: [
        {
          provide: vouchersConfig.KEY,
          useValue: { maintenanceIntervalSeconds: 0, takeGraceSeconds: 1 },
        },
        { provide: 'IVoucherRepository', useClass: PrismaVoucherRepository },
        { provide: 'IVoucherUsageStore', useClass: RedisVoucherUsageStore },
        VoucherChecker,
        VoucherUsageReader,
        VoucherUsageRebuilder,
        RedeemVoucherHandler,
        UndoVoucherTakeHandler,
        ReturnVoucherUseHandler,
        RepairLeakedVoucherTakesHandler,
        CheckVoucherHandler,
        PreviewVoucherHandler,
        ListVouchersHandler,
        FakeGetCartHandler,
      ],
    }).compile();
    await module.init();
    prisma = module.get(PrismaService);
    redis = module.get(RedisService).getClient();
    commands = module.get(CommandBus);
    queries = module.get(QueryBus);
  });

  const cleanRedis = async () => {
    const keys = await redis.keys('ecom:v1:voucher:*');
    if (keys.length > 0) await redis.del(...keys);
  };
  const cleanPostgres = async () => {
    await prisma.order.deleteMany({ where: { id: { startsWith: 'vit_' } } });
    await prisma.voucher.deleteMany({ where: { id: { startsWith: 'vit_' } } });
    await prisma.user.deleteMany({ where: { id: { startsWith: 'vit_' } } });
  };

  beforeEach(async () => {
    cartSubtotal = 320_000;
    cartLineCount = 1;
    await cleanRedis();
    await cleanPostgres();
    await voucher({ id: FIFTY_K, code: 'VIT50K' });
  });

  afterAll(async () => {
    await cleanRedis();
    await cleanPostgres();
    await module.close();
  });

  // ── helpers ────────────────────────────────────────────────────────────────

  const voucher = (
    overrides: Partial<{
      id: string;
      code: string;
      name: string;
      type: 'FIXED_AMOUNT' | 'PERCENTAGE';
      value: number;
      maxDiscount: number | null;
      minOrderValue: number;
      totalLimit: number;
      perUserLimit: number;
      startsAt: Date;
      endsAt: Date;
      active: boolean;
    }> = {},
  ) =>
    prisma.voucher.create({
      data: {
        id: FIFTY_K,
        code: 'VIT50K',
        name: 'Giảm 50 nghìn',
        type: 'FIXED_AMOUNT',
        value: 50_000,
        maxDiscount: null,
        minOrderValue: 200_000,
        totalLimit: 100,
        perUserLimit: 1,
        startsAt: new Date(Date.now() - 24 * 3600_000),
        endsAt: new Date(Date.now() + 24 * 3600_000),
        active: true,
        ...overrides,
      },
    });

  const user = (id: string) =>
    prisma.user.upsert({ where: { id }, create: { id }, update: {} });

  const redeem = (
    orderId: string,
    userId: string,
    code = 'VIT50K',
    subtotal = 320_000,
  ): Promise<RedeemVoucherResult> =>
    commands.execute(new RedeemVoucherCommand(orderId, userId, code, subtotal));

  /** What an order that used a voucher looks like in Postgres (written by the order module in real life). */
  const saveOrder = async (
    id: string,
    userId: string,
    options: {
      voucherId?: string;
      status?: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED' | 'DELIVERED';
      returnPending?: boolean;
    } = {},
  ) => {
    await user(userId);
    const voucherId = options.voucherId ?? FIFTY_K;
    await prisma.order.create({
      data: {
        id,
        userId,
        idempotencyKey: id,
        paymentMethod: 'COD',
        status: options.status ?? 'PENDING',
        total: 270_000,
        discountAmount: 50_000,
        voucherId,
        voucherCode: 'VIT50K',
        voucherReturnPending: options.returnPending ?? false,
        shippingAddress: {},
        expiresAt: new Date(Date.now() + 900_000),
      },
    });
  };

  const counters = async (voucherId = FIFTY_K, userId?: string) => {
    const used = await redis.get(KEYS.USED(voucherId));
    const byUser = userId
      ? await redis.get(KEYS.USED_BY_USER(voucherId, userId))
      : null;
    return {
      used: used === null ? null : Number(used),
      byUser: byUser === null ? null : Number(byUser),
    };
  };

  const failure = async (work: Promise<unknown>) => {
    try {
      await work;
    } catch (error) {
      return error as { code: string; status: number; details?: unknown };
    }
    throw new Error('expected a failure, none happened');
  };

  // ── AC-4: taking a use ────────────────────────────────────────────────────

  describe('taking a use (AC-4)', () => {
    it('gives the discount, raises both counters and leaves a "took a use" record', async () => {
      await user('vit_u1');
      const result = await redeem('vit_o1', 'vit_u1', ' vit50k ');

      expect(result).toEqual({
        voucherId: FIFTY_K,
        code: 'VIT50K',
        discountAmount: 50_000,
      });
      expect(await counters(FIFTY_K, 'vit_u1')).toEqual({ used: 1, byUser: 1 });
      expect(await redis.get(KEYS.TAKEN('vit_o1'))).toBe(`${FIFTY_K}|vit_u1`);
      expect(await redis.zscore(KEYS.TAKEN_INDEX, 'vit_o1')).not.toBeNull();
    });

    it('checks the voucher again on every take (AC-3 applies)', async () => {
      expect((await failure(redeem('vit_o1', 'vit_u1', 'NOPE'))).code).toBe(
        VoucherErrorCodes.NOT_FOUND.code,
      );
      const below = await failure(
        redeem('vit_o2', 'vit_u1', 'VIT50K', 100_000),
      );
      expect(below).toMatchObject({
        code: VoucherErrorCodes.NOT_APPLICABLE.code,
        details: { reason: 'BELOW_MINIMUM', minOrderValue: 200_000 },
      });
      // Nothing was taken by any of the refusals
      expect(await counters()).toEqual({ used: null, byUser: null });
    });
  });

  describe('the reasons a voucher cannot be used (AC-3)', () => {
    it.each([
      ['DISABLED', { active: false }],
      [
        'NOT_STARTED',
        {
          startsAt: new Date(Date.now() + 3600_000),
          endsAt: new Date(Date.now() + 7200_000),
        },
      ],
      [
        'ENDED',
        {
          startsAt: new Date(Date.now() - 7200_000),
          endsAt: new Date(Date.now() - 3600_000),
        },
      ],
    ])('refuses a voucher that is %s with VOU-002', async (reason, change) => {
      await voucher({ id: 'vit_other', code: 'VITOTHER', ...change });
      const error = await failure(redeem('vit_o1', 'vit_u1', 'VITOTHER'));
      expect(error).toMatchObject({
        code: VoucherErrorCodes.NOT_ACTIVE.code,
        status: 409,
        details: { reason },
      });
    });
  });

  // ── AC-5, AC-6: the race for the last uses ────────────────────────────────

  describe('the race for the last uses', () => {
    it('AC-5: 1000 people go for 100 uses: exactly 100 get one', async () => {
      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { totalLimit: 100 },
      });
      const people = Array.from({ length: 1000 }, (_, i) => `vit_p${i}`);

      const results = await Promise.allSettled(
        people.map((userId, i) => redeem(`vit_race_${i}`, userId)),
      );

      const won = results.filter((r) => r.status === 'fulfilled');
      const lost = results.filter(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      );
      expect(won).toHaveLength(100);
      expect(lost).toHaveLength(900);
      // Every loser was told the voucher is used up, nobody got a 500
      for (const l of lost) {
        expect(l.reason).toMatchObject({
          code: VoucherErrorCodes.USED_UP.code,
        });
      }
      expect((await counters()).used).toBe(100);
    }, 60_000);

    it('AC-6: one person sends 20 requests at once for a voucher of one use each: exactly 1 works', async () => {
      const results = await Promise.allSettled(
        Array.from({ length: 20 }, (_, i) => redeem(`vit_dup_${i}`, 'vit_u1')),
      );

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const lost = results.filter(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      );
      expect(lost).toHaveLength(19);
      for (const l of lost) {
        expect(l.reason).toMatchObject({
          code: VoucherErrorCodes.USER_LIMIT_REACHED.code,
        });
      }
      expect(await counters(FIFTY_K, 'vit_u1')).toEqual({ used: 1, byUser: 1 });
    });

    it('AC-6: two people with 3 uses each and 5 uses in all: 5 in total, never more than 3 each', async () => {
      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { totalLimit: 5, perUserLimit: 3 },
      });
      const attempts = ['vit_a', 'vit_b'].flatMap((userId) =>
        Array.from({ length: 10 }, (_, i) => ({
          userId,
          orderId: `vit_${userId}_${i}`,
        })),
      );

      const results = await Promise.allSettled(
        attempts.map((a) => redeem(a.orderId, a.userId)),
      );

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5);
      const a = (await counters(FIFTY_K, 'vit_a')).byUser ?? 0;
      const b = (await counters(FIFTY_K, 'vit_b')).byUser ?? 0;
      expect(a + b).toBe(5);
      expect(a).toBeLessThanOrEqual(3);
      expect(b).toBeLessThanOrEqual(3);
      expect((await counters()).used).toBe(5);
    });
  });

  // ── AC-7: a request sent again ────────────────────────────────────────────

  describe('a request sent again for the same order (AC-7)', () => {
    it('one after another: the second takes nothing more', async () => {
      const first = await redeem('vit_o1', 'vit_u1');
      const second = await redeem('vit_o1', 'vit_u1');

      expect(second).toEqual(first);
      expect(await counters(FIFTY_K, 'vit_u1')).toEqual({ used: 1, byUser: 1 });
    });

    it('ten at once: the counters go up by one', async () => {
      const results = await Promise.all(
        Array.from({ length: 10 }, () => redeem('vit_o1', 'vit_u1')),
      );

      expect(new Set(results.map((r) => r.discountAmount)).size).toBe(1);
      expect(await counters(FIFTY_K, 'vit_u1')).toEqual({ used: 1, byUser: 1 });
    });

    it('the same order with a different voucher is refused with VOU-006 and changes nothing', async () => {
      await voucher({
        id: TEN_PERCENT,
        code: 'VIT10',
        type: 'PERCENTAGE',
        value: 10,
        maxDiscount: 100_000,
        minOrderValue: 0,
        perUserLimit: 3,
      });
      await redeem('vit_o1', 'vit_u1');

      const error = await failure(redeem('vit_o1', 'vit_u1', 'VIT10'));

      expect(error).toMatchObject({
        code: VoucherErrorCodes.ORDER_HOLDS_ANOTHER_VOUCHER.code,
      });
      expect(await counters(TEN_PERCENT, 'vit_u1')).toEqual({
        used: null,
        byUser: null,
      });
      expect(await counters(FIFTY_K, 'vit_u1')).toEqual({ used: 1, byUser: 1 });
    });
  });

  // ── AC-8: undo ────────────────────────────────────────────────────────────

  describe('undoing a take (AC-8)', () => {
    it('gives the use back once and removes the record; again does nothing', async () => {
      await redeem('vit_o1', 'vit_u1');

      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          commands.execute(new UndoVoucherTakeCommand('vit_o1')),
        ),
      );

      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await counters(FIFTY_K, 'vit_u1')).toEqual({ used: 0, byUser: 0 });
      expect(await redis.exists(KEYS.TAKEN('vit_o1'))).toBe(0);
      expect(await commands.execute(new UndoVoucherTakeCommand('vit_o1'))).toBe(
        false,
      );
      expect((await counters()).used).toBe(0);
    });

    it('does nothing for an order that took no use', async () => {
      expect(
        await commands.execute(new UndoVoucherTakeCommand('vit_never')),
      ).toBe(false);
    });
  });

  // ── AC-9, AC-10: giving a use back after the order closes ─────────────────

  describe('giving a use back when the order closes (AC-9, AC-10)', () => {
    const giveBack = (orderId: string, userId = 'vit_u1') =>
      commands.execute(new ReturnVoucherUseCommand(orderId, FIFTY_K, userId));

    it('lowers both counters and lets the same person use the voucher again', async () => {
      // The order takes the use first and is saved after, as in real life
      await redeem('vit_o1', 'vit_u1');
      await saveOrder('vit_o1', 'vit_u1');
      expect(await failure(redeem('vit_o2', 'vit_u1'))).toMatchObject({
        code: VoucherErrorCodes.USER_LIMIT_REACHED.code,
      });

      await giveBack('vit_o1');

      expect(await counters(FIFTY_K, 'vit_u1')).toEqual({ used: 0, byUser: 0 });
      expect(await redeem('vit_o2', 'vit_u1')).toMatchObject({
        discountAmount: 50_000,
      });
    });

    it('gives back only once, however many times and however many at the same time', async () => {
      await redeem('vit_o1', 'vit_u1');
      await redeem('vit_o2', 'vit_u2');
      await redeem('vit_o3', 'vit_u3');

      const results = await Promise.all(
        Array.from({ length: 10 }, () => giveBack('vit_o1')),
      );

      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await giveBack('vit_o1')).toBe(false);
      // The other two uses are still counted
      expect((await counters()).used).toBe(2);
      expect((await counters(FIFTY_K, 'vit_u1')).byUser).toBe(0);
      expect((await counters(FIFTY_K, 'vit_u2')).byUser).toBe(1);
    });

    it('does not create a counter Redis does not have, and never goes below zero', async () => {
      await giveBack('vit_o1');

      expect(await counters(FIFTY_K, 'vit_u1')).toEqual({
        used: null,
        byUser: null,
      });

      await redis.set(KEYS.USED(FIFTY_K), '0');
      await redis.set(KEYS.USED_BY_USER(FIFTY_K, 'vit_u1'), '0');
      await giveBack('vit_o9');
      expect(await counters(FIFTY_K, 'vit_u1')).toEqual({ used: 0, byUser: 0 });
    });
  });

  // ── AC-11: Redis lost its counters ────────────────────────────────────────

  describe('Redis lost its counters (AC-11)', () => {
    it('rebuilds them from the orders and does not give out more than the limit', async () => {
      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { totalLimit: 10, perUserLimit: 3 },
      });
      // 6 live uses (2 of them by user A), 3 cancelled ones whose use was given back
      await saveOrder('vit_l1', 'vit_a');
      await saveOrder('vit_l2', 'vit_a', { status: 'CONFIRMED' });
      await saveOrder('vit_l3', 'vit_b', { status: 'DELIVERED' });
      await saveOrder('vit_l4', 'vit_b');
      await saveOrder('vit_l5', 'vit_c');
      await saveOrder('vit_l6', 'vit_d');
      await saveOrder('vit_x1', 'vit_a', { status: 'CANCELLED' });
      await saveOrder('vit_x2', 'vit_b', { status: 'EXPIRED' });
      await saveOrder('vit_x3', 'vit_c', { status: 'CANCELLED' });
      await cleanRedis(); // Redis is wiped

      const result = await redeem('vit_new', 'vit_a');

      expect(result.discountAmount).toBe(50_000);
      expect(await counters(FIFTY_K, 'vit_a')).toEqual({ used: 7, byUser: 3 });
      // One more for A would be a fourth: refused, although the voucher is not used up
      expect(await failure(redeem('vit_new2', 'vit_a'))).toMatchObject({
        code: VoucherErrorCodes.USER_LIMIT_REACHED.code,
      });
    });

    it('counts an order that is closed but has not given its use back yet', async () => {
      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { totalLimit: 1, perUserLimit: 1 },
      });
      await saveOrder('vit_c1', 'vit_a', {
        status: 'CANCELLED',
        returnPending: true,
      });
      await cleanRedis();

      // Redis still counts it (the use has not been given back), so a rebuild must too
      expect(await failure(redeem('vit_o1', 'vit_b'))).toMatchObject({
        code: VoucherErrorCodes.USED_UP.code,
      });
    });

    it('20 requests that all need the rebuild read Postgres once and still give out exactly the limit', async () => {
      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { totalLimit: 10, perUserLimit: 1 },
      });
      const spy = vi.spyOn(
        module.get<PrismaVoucherRepository>('IVoucherRepository'),
        'countUses',
      );

      const results = await Promise.allSettled(
        Array.from({ length: 20 }, (_, i) => redeem(`vit_r${i}`, `vit_ru${i}`)),
      );

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(10);
      expect(spy).toHaveBeenCalledTimes(1);
      expect((await counters()).used).toBe(10);
      spy.mockRestore();
    });

    it('never overwrites a counter that is already there', async () => {
      await redis.set(KEYS.USED(FIFTY_K), '7');
      const store = module.get<RedisVoucherUsageStore>('IVoucherUsageStore');

      expect(await store.setUsedIfAbsent(FIFTY_K, 0)).toBe(false);
      expect((await counters()).used).toBe(7);
    });
  });

  // ── AC-7: the check does not count an order against itself ───────────────

  describe('checking a voucher for an order that already took its use (AC-7)', () => {
    const check = (userId: string, orderId?: string) =>
      queries.execute(
        new CheckVoucherQuery(userId, 'VIT50K', 320_000, orderId),
      );

    it('lets the order through when the person has used up their share, and still refuses the same person without it', async () => {
      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { totalLimit: 5, perUserLimit: 1 },
      });
      await redeem('vit_o1', 'vit_u1');

      expect(await failure(check('vit_u1'))).toMatchObject({
        code: VoucherErrorCodes.USER_LIMIT_REACHED.code,
      });
      await expect(check('vit_u1', 'vit_o1')).resolves.toMatchObject({
        discountAmount: 50_000,
      });
    });

    it('lets the order through when the voucher has been used up by it, and still refuses everybody else', async () => {
      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { totalLimit: 1, perUserLimit: 1 },
      });
      await redeem('vit_o1', 'vit_u1');

      expect(await failure(check('vit_u2'))).toMatchObject({
        code: VoucherErrorCodes.USED_UP.code,
      });
      await expect(check('vit_u1', 'vit_o1')).resolves.toMatchObject({
        discountAmount: 50_000,
      });
    });

    it('does not help another order, another person, or an order that took no use', async () => {
      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { totalLimit: 5, perUserLimit: 1 },
      });
      await redeem('vit_o1', 'vit_u1');

      expect(await failure(check('vit_u1', 'vit_other_order'))).toMatchObject({
        code: VoucherErrorCodes.USER_LIMIT_REACHED.code,
      });
      // Another person, even naming the order that took the use, is not that order
      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { totalLimit: 1 },
      });
      expect(await failure(check('vit_u2', 'vit_o1'))).toMatchObject({
        code: VoucherErrorCodes.USED_UP.code,
      });
    });

    it('still checks everything that is not about the counters', async () => {
      await redeem('vit_o1', 'vit_u1');
      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { active: false },
      });

      expect(await failure(check('vit_u1', 'vit_o1'))).toMatchObject({
        code: VoucherErrorCodes.NOT_ACTIVE.code,
      });
    });
  });

  // ── AC-12: SQL edits take effect at once ──────────────────────────────────

  describe('editing a voucher with SQL (AC-12)', () => {
    it('a higher limit works at once, without touching Redis', async () => {
      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { totalLimit: 1, perUserLimit: 1 },
      });
      await redeem('vit_o1', 'vit_u1');
      expect(await failure(redeem('vit_o2', 'vit_u2'))).toMatchObject({
        code: VoucherErrorCodes.USED_UP.code,
      });

      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { totalLimit: 2 },
      });

      expect(await redeem('vit_o2', 'vit_u2')).toMatchObject({
        discountAmount: 50_000,
      });
    });

    it('switching it off or ending it is refused at once', async () => {
      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { active: false },
      });
      expect(await failure(redeem('vit_o1', 'vit_u1'))).toMatchObject({
        code: VoucherErrorCodes.NOT_ACTIVE.code,
        details: { reason: 'DISABLED' },
      });

      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: {
          active: true,
          endsAt: new Date(Date.now() - 3_600_000),
          startsAt: new Date(Date.now() - 7_200_000),
        },
      });
      expect(await failure(redeem('vit_o1', 'vit_u1'))).toMatchObject({
        details: { reason: 'ENDED' },
      });
    });
  });

  // ── AC-13: Redis is down ──────────────────────────────────────────────────

  describe('Redis does not answer (AC-13)', () => {
    it('refuses with VOU-007 and hands out nothing', async () => {
      const store = module.get<RedisVoucherUsageStore>('IVoucherUsageStore');
      const spy = vi
        .spyOn(module.get(RedisService), 'getClient')
        .mockImplementation(() => {
          throw new Error('connection lost');
        });

      const redeemFailure = await failure(redeem('vit_o1', 'vit_u1'));
      const peekFailure = await failure(
        queries.execute(new CheckVoucherQuery('vit_u1', 'VIT50K', 320_000)),
      );
      const giveBackFailure = await failure(
        store.giveBack('vit_o1', FIFTY_K, 'vit_u1'),
      );
      spy.mockRestore();

      for (const error of [redeemFailure, peekFailure, giveBackFailure]) {
        expect(error).toMatchObject({
          code: VoucherErrorCodes.UNAVAILABLE.code,
          status: 503,
        });
      }
      expect(await counters()).toEqual({ used: null, byUser: null });
    });
  });

  // ── AC-14: a process died after taking ────────────────────────────────────

  describe('repairing a use taken for an order that was never saved (AC-14)', () => {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const repair = () =>
      commands.execute(new RepairLeakedVoucherTakesCommand());

    it('gives the use back when no order exists, once', async () => {
      await redeem('vit_ghost', 'vit_u1'); // "the process died here": the order is never saved
      await sleep(1100); // longer than the grace period of the test (1 second)

      expect(await repair()).toEqual({ cleared: 0, returned: 1 });

      expect(await counters(FIFTY_K, 'vit_u1')).toEqual({ used: 0, byUser: 0 });
      expect(await redis.exists(KEYS.TAKEN('vit_ghost'))).toBe(0);
      expect(await repair()).toEqual({ cleared: 0, returned: 0 });
      expect((await counters()).used).toBe(0);
    });

    it('leaves the use alone when the order was saved, and only stops watching it', async () => {
      await redeem('vit_real', 'vit_u1');
      await saveOrder('vit_real', 'vit_u1');
      await sleep(1100);

      expect(await repair()).toEqual({ cleared: 1, returned: 0 });

      expect(await counters(FIFTY_K, 'vit_u1')).toEqual({ used: 1, byUser: 1 });
      expect(await redis.zscore(KEYS.TAKEN_INDEX, 'vit_real')).toBeNull();
    });

    it('does not touch a record newer than the grace period (a request may still be running)', async () => {
      await redeem('vit_fresh', 'vit_u1');

      expect(await repair()).toEqual({ cleared: 0, returned: 0 });

      expect(await counters(FIFTY_K, 'vit_u1')).toEqual({ used: 1, byUser: 1 });
    });
  });

  // ── AC-1, AC-2: preview ───────────────────────────────────────────────────

  describe('preview (AC-1, AC-2)', () => {
    const preview = (
      code: string,
      userId = 'vit_u1',
    ): Promise<VoucherPreview> =>
      queries.execute(new PreviewVoucherQuery(userId, code));

    it('shows the discount and the total to pay', async () => {
      expect(await preview('vit50k ')).toEqual({
        code: 'VIT50K',
        name: 'Giảm 50 nghìn',
        discountType: 'FIXED_AMOUNT',
        discountAmount: 50_000,
        subtotal: 320_000,
        total: 270_000,
      });
    });

    it('uses a percentage with a cap', async () => {
      await voucher({
        id: TEN_PERCENT,
        code: 'VIT10',
        type: 'PERCENTAGE',
        value: 10,
        maxDiscount: 100_000,
        minOrderValue: 0,
        perUserLimit: 3,
      });

      expect(await preview('VIT10')).toMatchObject({
        discountAmount: 32_000,
        total: 288_000,
      });
      cartSubtotal = 2_000_000;
      expect(await preview('VIT10')).toMatchObject({
        discountAmount: 100_000,
        total: 1_900_000,
      });
    });

    it('takes no use however often it is called, and by however many people', async () => {
      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { totalLimit: 1 },
      });

      await Promise.all(
        Array.from({ length: 30 }, (_, i) => preview('VIT50K', `vit_view${i}`)),
      );

      // Redis got its counters rebuilt (zero) and nobody lost the last use
      expect((await counters()).used).toBe(0);
      expect(await redeem('vit_o1', 'vit_u1')).toMatchObject({
        discountAmount: 50_000,
      });
    });

    it('says why a voucher cannot be used (AC-3)', async () => {
      expect(await failure(preview('NOPE'))).toMatchObject({ code: 'VOU-001' });
      cartSubtotal = 100_000;
      expect(await failure(preview('VIT50K'))).toMatchObject({
        code: 'VOU-003',
        details: { reason: 'BELOW_MINIMUM' },
      });
    });

    it('says the voucher is used up, or that this person has used their share', async () => {
      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { totalLimit: 2 },
      });
      await redeem('vit_o1', 'vit_u1');
      expect(await failure(preview('VIT50K', 'vit_u1'))).toMatchObject({
        code: 'VOU-005',
      });
      await redeem('vit_o2', 'vit_u2');
      expect(await failure(preview('VIT50K', 'vit_u3'))).toMatchObject({
        code: 'VOU-004',
      });
    });

    it('an empty cart is ORD-003', async () => {
      cartLineCount = 0;
      cartSubtotal = 0;
      expect(await failure(preview('VIT50K'))).toMatchObject({
        code: 'ORD-003',
      });
    });
  });

  // ── AC-18: the list ───────────────────────────────────────────────────────

  describe('the list of vouchers (AC-18)', () => {
    const list = (userId = 'vit_u1'): Promise<VoucherListItem[]> =>
      queries.execute(new ListVouchersQuery(userId));
    const byCode = (items: VoucherListItem[], code: string) =>
      items.find((item) => item.code === code);

    beforeEach(async () => {
      // A: usable.  B: minimum above the cart.  C: used up.  D: switched off.  E: this user used up their share.
      await voucher({ id: 'vit_b', code: 'VITB', minOrderValue: 900_000 });
      await voucher({
        id: 'vit_c',
        code: 'VITC',
        totalLimit: 1,
        perUserLimit: 1,
      });
      await voucher({ id: 'vit_d', code: 'VITD', active: false });
      await voucher({
        id: 'vit_e',
        code: 'VITE',
        totalLimit: 5,
        perUserLimit: 1,
      });
      await voucher({
        id: 'vit_f',
        code: 'VITF',
        startsAt: new Date(Date.now() + 3600_000),
        endsAt: new Date(Date.now() + 7200_000),
      });
      await prisma.voucher.update({
        where: { id: FIFTY_K },
        data: { code: 'VITA' },
      });
      await commands.execute(
        new RedeemVoucherCommand('vit_oc', 'vit_other', 'VITC', 320_000),
      );
      await commands.execute(
        new RedeemVoucherCommand('vit_oe', 'vit_u1', 'VITE', 320_000),
      );
    });

    it('lists the running vouchers, marks the usable ones and gives the reason for the others', async () => {
      const items = (await list()).filter((i) => i.code.startsWith('VIT'));

      expect(byCode(items, 'VITA')).toMatchObject({
        usable: true,
        reason: null,
        discountAmount: 50_000,
      });
      expect(byCode(items, 'VITB')).toMatchObject({
        usable: false,
        reason: 'BELOW_MINIMUM',
        discountAmount: null,
      });
      expect(byCode(items, 'VITC')).toMatchObject({
        usable: false,
        reason: 'USED_UP',
      });
      expect(byCode(items, 'VITE')).toMatchObject({
        usable: false,
        reason: 'USER_LIMIT_REACHED',
      });
      // Switched off and not started are not shown at all
      expect(byCode(items, 'VITD')).toBeUndefined();
      expect(byCode(items, 'VITF')).toBeUndefined();
    });

    it('puts the voucher that ends soonest first', async () => {
      await voucher({
        id: 'vit_soon',
        code: 'VITSOON',
        endsAt: new Date(Date.now() + 3600_000),
      });

      const codes = (await list()).map((i) => i.code);

      expect(codes.indexOf('VITSOON')).toBeLessThan(codes.indexOf('VITA'));
    });

    it('with an empty cart every voucher is BELOW_MINIMUM, and it is not an error', async () => {
      cartLineCount = 0;
      cartSubtotal = 0;

      const items = (await list()).filter((i) => i.code.startsWith('VIT'));

      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        expect(item).toMatchObject({ usable: false, reason: 'BELOW_MINIMUM' });
      }
    });

    it('does not take or change anything, and does not show ids or counts', async () => {
      const before = await redis.get(KEYS.USED('vit_b'));

      const items = await list();
      await list();

      for (const item of items) {
        expect(Object.keys(item).sort()).toEqual(
          [
            'code',
            'name',
            'discountType',
            'value',
            'maxDiscount',
            'minOrderValue',
            'endsAt',
            'usable',
            'reason',
            'discountAmount',
          ].sort(),
        );
      }
      // VITB was only read (its counter is rebuilt to 0), nothing was taken
      expect(before === null || before === '0').toBe(true);
      expect(await redis.get(KEYS.USED('vit_b'))).toBe('0');
    });

    it('reads the counters of the whole list in ONE call to Redis, not one per voucher', async () => {
      const client = module.get(RedisService).getClient();
      const mget = vi.spyOn(client, 'mget');
      await list(); // the first call may rebuild counters
      mget.mockClear();

      await list();

      expect(mget).toHaveBeenCalledTimes(1);
      mget.mockRestore();
    });

    it('is VOU-007 when Redis does not answer', async () => {
      const spy = vi
        .spyOn(module.get(RedisService), 'getClient')
        .mockImplementation(() => {
          throw new Error('connection lost');
        });
      const error = await failure(list());
      spy.mockRestore();

      expect(error).toMatchObject({ code: VoucherErrorCodes.UNAVAILABLE.code });
    });
  });

  // ── AC-17: the database protects itself ───────────────────────────────────

  describe('the database protects itself (AC-17)', () => {
    const bad = (data: Record<string, unknown>) =>
      failure(voucher({ id: 'vit_bad', code: 'VITBAD', ...data } as never));

    it.each([
      ['a code with lower case letters', { code: 'vitbad' }],
      ['a code that is too short', { code: 'AB' }],
      ['a value that is not positive', { value: 0 }],
      ['a percentage above 100', { type: 'PERCENTAGE', value: 150 }],
      [
        'a percentage that is not a whole number',
        { type: 'PERCENTAGE', value: 10.5 },
      ],
      ['a cap on a fixed-amount voucher', { maxDiscount: 1000 }],
      ['a negative minimum', { minOrderValue: -1 }],
      ['a total limit of 0', { totalLimit: 0 }],
      [
        'a per-person limit above the total',
        { totalLimit: 2, perUserLimit: 3 },
      ],
      [
        'an end before the start',
        { startsAt: new Date(), endsAt: new Date(Date.now() - 1000) },
      ],
    ])('refuses %s', async (_name, data) => {
      await expect(bad(data)).resolves.toBeDefined();
      expect(await prisma.voucher.count({ where: { id: 'vit_bad' } })).toBe(0);
    });

    it('refuses a second voucher with the same code', async () => {
      await expect(
        voucher({ id: 'vit_dup', code: 'VIT50K' }),
      ).rejects.toBeDefined();
    });

    it('refuses to delete a voucher that an order used', async () => {
      await saveOrder('vit_o1', 'vit_u1');

      await expect(
        prisma.voucher.delete({ where: { id: FIFTY_K } }),
      ).rejects.toBeDefined();
    });
  });
});
