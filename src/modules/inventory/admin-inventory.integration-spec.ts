import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { CommandBus } from '@nestjs/cqrs';
import { Logger } from '@nestjs/common';
import { Redis } from 'ioredis';
import {
  CACHE,
  DatabaseModule,
  InventoryErrorCodes,
  JobQueueModule,
  LockModule,
  PrismaService,
  RedisModule,
  RedisService,
  JwtAuthGuard,
  RolesGuard,
} from '@/core/index.js';
import { InventoryModule } from './inventory.module.js';
import { inventoryConfig, type InventoryConfig } from './inventory.config.js';
import {
  ConfirmReservationCommand,
  ReserveStockCommand,
  StockRebuilder,
} from './application/index.js';
import { AdminInventoryService } from './application/services/admin-inventory.service.js';
import type { IAvailabilityStore } from './domain/index.js';
import { InventoryStockFilter } from './application/admin-inventory.types.js';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const KEYS = CACHE.INVENTORY.KEYS;

const config: InventoryConfig = {
  reservationTtlSeconds: 900,
  maintenanceIntervalSeconds: 0,
  inflightGraceSeconds: 1,
};

/**
 * The admin stock screens against the real Postgres and Redis: what the SQL filters and counts,
 * and that changing the stock while customers are buying never leaves less stock than is held.
 */
describe('Admin inventory (Integration)', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let redis: Redis;
  let commands: CommandBus;
  let admin: AdminInventoryService;
  let store: IAvailabilityStore;

  const clean = async () => {
    const keys = await redis.keys('ecom:v1:inventory:*');
    if (keys.length > 0) await redis.del(...keys);
    const locks = await redis.keys('ecom:v1:lock:inventory:*');
    if (locks.length > 0) await redis.del(...locks);
    await prisma.reservation.deleteMany();
    await prisma.skuStock.deleteMany();
    await prisma.sku.deleteMany();
    await prisma.product.deleteMany();
    await prisma.category.deleteMany();
  };

  const addSku = async (
    id: string,
    over: { productId?: string; skuCode?: string; onHand?: number } = {},
  ) => {
    await prisma.sku.create({
      data: {
        id,
        productId: over.productId ?? 'ai_prod',
        price: 10,
        attributes: {},
        skuCode: over.skuCode ?? `CODE-${id}`,
      },
    });
    if (over.onHand !== undefined) {
      await prisma.skuStock.create({
        data: { skuId: id, onHand: over.onHand },
      });
    }
  };

  const hold = (skuId: string, qty: number, status = 'RESERVED') =>
    prisma.reservation.create({
      data: {
        id: `res_${skuId}_${qty}_${status}_${Math.random()}`,
        orderId: `order_${skuId}_${Math.random()}`,
        skuId,
        qty,
        status: status as 'RESERVED',
        expiresAt: new Date(Date.now() + 900_000),
      },
    });

  const reserve = (orderId: string, skuId: string, qty: number) =>
    commands.execute(new ReserveStockCommand(orderId, [{ skuId, qty }]));
  const rebuild = (skuId: string) =>
    moduleRef.get(StockRebuilder).rebuild([skuId]);
  const available = async (skuId: string) => {
    const value = await redis.get(KEYS.AVAILABLE(skuId));
    return value === null ? null : Number(value);
  };
  const onHand = async (skuId: string) =>
    (await prisma.skuStock.findUniqueOrThrow({ where: { skuId } })).onHand;
  const held = async (skuId: string) =>
    (
      await prisma.reservation.aggregate({
        _sum: { qty: true },
        where: { skuId, status: 'RESERVED' },
      })
    )._sum.qty ?? 0;

  beforeAll(async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        DatabaseModule,
        RedisModule,
        LockModule,
        JobQueueModule,
        InventoryModule,
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .overrideProvider(inventoryConfig.KEY)
      .useValue(config)
      .compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
    redis = moduleRef.get(RedisService).getClient();
    commands = moduleRef.get(CommandBus);
    admin = moduleRef.get(AdminInventoryService);
    store = moduleRef.get<IAvailabilityStore>('IAvailabilityStore', {
      strict: false,
    });
  });

  beforeEach(async () => {
    await clean();
    await prisma.category.create({
      data: { id: 'ai_cat', name: 'Admin inventory', path: '/ai_cat/' },
    });
    await prisma.product.create({
      data: { id: 'ai_prod', categoryId: 'ai_cat', name: 'Áo thun Admin' },
    });
  });

  afterAll(async () => {
    await clean();
    await moduleRef.close();
  });

  describe('the LOW / OUT filter, the stats and the search are worked out by the database', () => {
    beforeEach(async () => {
      await addSku('s_normal', { onHand: 50 }); // available 50
      await addSku('s_low', { onHand: 8 }); // 8 - 2 held = 6
      await hold('s_low', 2);
      await addSku('s_out_held', { onHand: 3 }); // 3 - 3 held = 0
      await hold('s_out_held', 3);
      await addSku('s_out_zero', { onHand: 0 }); // 0
      await addSku('s_no_stock_row'); // no stock row at all = 0
      await addSku('s_edge', { onHand: 10 }); // available 10 is still LOW
      await addSku('s_over', { onHand: 11 }); // available 11 is not LOW
      await hold('s_normal', 4, 'CONFIRMED'); // only RESERVED counts as held
      await hold('s_normal', 4, 'RELEASED');
    });

    const idsOf = async (status?: InventoryStockFilter) =>
      (await admin.listInventory({ status, limit: 100 })).data
        .map((item) => item.id)
        .sort();

    it('lists every SKU with on hand, held and available', async () => {
      const { data, meta } = await admin.listInventory({ limit: 100 });

      expect(meta.total).toBe(7);
      const low = data.find((item) => item.id === 's_low')!;
      expect(low).toMatchObject({
        totalStock: 8,
        reserved: 2,
        available: 6,
        productName: 'Áo thun Admin',
      });
      const normal = data.find((item) => item.id === 's_normal')!;
      expect(normal).toMatchObject({ totalStock: 50, reserved: 0 });
      const noRow = data.find((item) => item.id === 's_no_stock_row')!;
      expect(noRow).toMatchObject({ totalStock: 0, available: 0 });
    });

    it('LOW is 1 to 10 available, OUT is 0 (a SKU with no stock row is OUT)', async () => {
      expect(await idsOf(InventoryStockFilter.LOW)).toEqual([
        's_edge',
        's_low',
      ]);
      expect(await idsOf(InventoryStockFilter.OUT)).toEqual([
        's_no_stock_row',
        's_out_held',
        's_out_zero',
      ]);
    });

    it('counts the total of the filter in the database, and pages it', async () => {
      const first = await admin.listInventory({
        status: InventoryStockFilter.OUT,
        page: 1,
        limit: 2,
      });
      const second = await admin.listInventory({
        status: InventoryStockFilter.OUT,
        page: 2,
        limit: 2,
      });

      expect(first.data).toHaveLength(2);
      expect(second.data).toHaveLength(1);
      expect(first.meta).toMatchObject({
        total: 3,
        totalPages: 2,
        hasMore: true,
      });
      expect(second.meta.hasMore).toBe(false);
      const all = [...first.data, ...second.data].map((item) => item.id);
      expect(new Set(all).size).toBe(3);
    });

    it('gives the stats of all SKUs in one answer', async () => {
      expect(await admin.getInventoryStats()).toEqual({
        totalSkus: 7,
        totalStock: 50 + 8 + 3 + 0 + 0 + 10 + 11,
        lowStockCount: 2,
        outOfStockCount: 3,
      });
    });

    it('gives zeroes when there is no SKU', async () => {
      await prisma.reservation.deleteMany();
      await prisma.skuStock.deleteMany();
      await prisma.sku.deleteMany();

      expect(await admin.getInventoryStats()).toEqual({
        totalSkus: 0,
        totalStock: 0,
        lowStockCount: 0,
        outOfStockCount: 0,
      });
    });

    it('searches the SKU code and the product name, ignoring case', async () => {
      await addSku('s_named', { skuCode: 'OXF-M-BLUE', onHand: 5 });

      const byCode = await admin.listInventory({ q: 'oxf-m' });
      const byName = await admin.listInventory({ q: 'ÁO THUN', limit: 100 });

      expect(byCode.data.map((item) => item.id)).toEqual(['s_named']);
      expect(byName.meta.total).toBe(8);
    });

    it('takes % and _ in a search as plain characters, not as wildcards', async () => {
      await addSku('s_percent', { skuCode: 'SALE-50%', onHand: 5 });

      const percent = await admin.listInventory({ q: '50%' });
      // As a wildcard "_" would match the "-" of "CODE-s_normal"; as a plain character it matches nothing
      const underscore = await admin.listInventory({ q: 'CODE_s' });
      const everything = await admin.listInventory({ q: '%' });

      expect(percent.data.map((item) => item.id)).toEqual(['s_percent']);
      expect(underscore.data).toEqual([]);
      expect(everything.data.map((item) => item.id)).toEqual(['s_percent']);
    });

    it('exports the same SKUs as the list, with the same filter', async () => {
      const csv = await admin.exportInventoryCsv({
        status: InventoryStockFilter.LOW,
      });

      const lines = csv.slice(1).split('\r\n');
      expect(lines).toHaveLength(3); // header + s_low + s_edge
      expect(csv).toContain('"CODE-s_low"');
      expect(csv).toContain('"CODE-s_edge"');
      expect(csv).not.toContain('"CODE-s_normal"');
    });
  });

  describe('changing the stock while customers are buying', () => {
    it('adds stock: Postgres and the Redis number both go up by the difference', async () => {
      await addSku('s1', { onHand: 10 });
      await rebuild('s1');
      await reserve('o1', 's1', 4); // available 6

      const item = await admin.adjustStock('s1', { totalStock: 25 });

      expect(item).toMatchObject({
        totalStock: 25,
        reserved: 4,
        available: 21,
      });
      expect(await onHand('s1')).toBe(25);
      expect(await available('s1')).toBe(21);
    });

    it('takes stock away down to exactly what is held, and the payment still goes through', async () => {
      await addSku('s1', { onHand: 10 });
      await rebuild('s1');
      await reserve('o1', 's1', 6);

      const item = await admin.adjustStock('s1', { totalStock: 6 });
      expect(item).toMatchObject({ totalStock: 6, reserved: 6, available: 0 });
      expect(await available('s1')).toBe(0);

      await commands.execute(new ConfirmReservationCommand('o1'));
      expect(await onHand('s1')).toBe(0);
    });

    it('refuses stock below the units held in Postgres, and changes nothing', async () => {
      await addSku('s1', { onHand: 10 });
      await rebuild('s1');
      await reserve('o1', 's1', 6);

      await expect(
        admin.adjustStock('s1', { totalStock: 5 }),
      ).rejects.toMatchObject({
        code: InventoryErrorCodes.INVALID_STOCK_ADJUSTMENT.code,
      });

      expect(await onHand('s1')).toBe(10);
      expect(await available('s1')).toBe(4);
    });

    it('refuses stock below an order that Redis already holds but Postgres has not saved yet', async () => {
      await addSku('s1', { onHand: 10 });
      await rebuild('s1');
      // The order took its units in Redis and is about to write its lines to Postgres:
      // Postgres still shows nothing held
      await store.hold('o_inflight', 'fp', [{ skuId: 's1', qty: 8 }]);
      expect(await held('s1')).toBe(0);
      expect(await available('s1')).toBe(2);

      await expect(
        admin.adjustStock('s1', { totalStock: 5 }),
      ).rejects.toMatchObject({
        code: InventoryErrorCodes.INVALID_STOCK_ADJUSTMENT.code,
      });

      // The transaction was undone and the in-flight order's units are untouched
      expect(await onHand('s1')).toBe(10);
      expect(await available('s1')).toBe(2);
    });

    it('keeps the units of an order being placed when stock is added (the old way, forgetting the number, lost them)', async () => {
      await addSku('s1', { onHand: 10 });
      await rebuild('s1');
      await store.hold('o_inflight', 'fp', [{ skuId: 's1', qty: 8 }]);

      await admin.adjustStock('s1', { totalStock: 20 });

      // 20 on hand - 8 held by the order in flight; a rebuild from Postgres would say 20
      expect(await available('s1')).toBe(12);
    });

    it('creates the stock row of a SKU that never had one, without inventing a Redis number', async () => {
      await addSku('s_new');

      const item = await admin.adjustStock('s_new', { totalStock: 7 });

      expect(item).toMatchObject({ totalStock: 7, available: 7 });
      expect(await onHand('s_new')).toBe(7);
      expect(await available('s_new')).toBeNull();
    });

    it('does not touch the Redis number of a SKU Redis has none for; the next rebuild reads the new stock', async () => {
      await addSku('s1', { onHand: 10 });

      await admin.adjustStock('s1', { totalStock: 15 });
      await rebuild('s1');

      expect(await available('s1')).toBe(15);
    });

    it('answers SKU-not-found for an unknown SKU and writes nothing', async () => {
      await expect(
        admin.adjustStock('ghost', { totalStock: 5 }),
      ).rejects.toMatchObject({
        code: InventoryErrorCodes.SKU_NOT_FOUND.code,
      });
      expect(await prisma.skuStock.count()).toBe(0);
    });

    it('changes nothing when Redis cannot be reached', async () => {
      await addSku('s1', { onHand: 10 });
      await rebuild('s1');
      const spy = vi.spyOn(store, 'adjust').mockRejectedValue(
        Object.assign(new Error('down'), {
          code: InventoryErrorCodes.STOCK_UNAVAILABLE.code,
        }),
      );

      await expect(
        admin.adjustStock('s1', { totalStock: 20 }),
      ).rejects.toThrow();
      spy.mockRestore();

      expect(await onHand('s1')).toBe(10);
      expect(await available('s1')).toBe(10);
    });

    it('two adjustments at the same time run one after the other: the last one wins whole, never a mix', async () => {
      await addSku('s1', { onHand: 10 });
      await rebuild('s1');

      await Promise.all([
        admin.adjustStock('s1', { totalStock: 30 }),
        admin.adjustStock('s1', { totalStock: 50 }),
      ]);

      const final = await onHand('s1');
      expect([30, 50]).toContain(final);
      expect(await available('s1')).toBe(final);
    });

    it('while 40 orders race for the stock, an adjustment never leaves less on hand than is held, and Redis stays equal to on hand minus held', async () => {
      await addSku('s1', { onHand: 30 });
      await rebuild('s1');

      const buyers = Array.from({ length: 40 }, (_, i) =>
        reserve(`race_${i}`, 's1', 1).then(
          () => 'bought',
          () => 'refused',
        ),
      );
      const adjustments = [20, 14, 25, 12].map((total) =>
        admin.adjustStock('s1', { totalStock: total }).then(
          () => 'adjusted',
          (error: any) => error.code as string,
        ),
      );

      const [bought, results] = await Promise.all([
        Promise.all(buyers),
        Promise.all(adjustments),
      ]);

      const finalOnHand = await onHand('s1');
      const finalHeld = await held('s1');
      expect(finalHeld).toBe(bought.filter((r) => r === 'bought').length);
      expect(finalHeld).toBeLessThanOrEqual(finalOnHand);
      expect(await available('s1')).toBe(finalOnHand - finalHeld);
      // every refused adjustment was refused for the right reason
      for (const result of results) {
        expect([
          'adjusted',
          InventoryErrorCodes.INVALID_STOCK_ADJUSTMENT.code,
        ]).toContain(result);
      }
    });
  });
});
