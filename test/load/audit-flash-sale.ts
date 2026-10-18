import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import dotenv from 'dotenv';

dotenv.config();

const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://root:rootpassword@localhost:6432/ecom_db?schema=public&pgbouncer=true';
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

const FLASH_SKU_ID = 'sku_flash_iphone';
const REDIS_AVAIL_KEY = `ecom:v1:inventory:v1:available:${FLASH_SKU_ID}`;

async function main() {
  console.log('========================================================');
  console.log(' FLASH SALE DATA INTEGRITY & CONCURRENCY AUDIT');
  console.log('========================================================');

  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });
  await prisma.$connect();

  const redis = new Redis(REDIS_URL);

  try {
    // 1. Audit Orders
    const ordersCount = await prisma.order.count({
      where: {
        userId: { startsWith: 'user_flash_' },
      },
    });

    const orderItemsCount = await prisma.orderItem.count({
      where: { skuId: FLASH_SKU_ID },
    });

    // 2. Audit Reservations
    const confirmedReservations = await prisma.reservation.count({
      where: {
        skuId: FLASH_SKU_ID,
        status: 'CONFIRMED',
      },
    });

    const pendingReservations = await prisma.reservation.count({
      where: {
        skuId: FLASH_SKU_ID,
        status: 'RESERVED',
      },
    });

    // 3. Audit SkuStock
    const stock = await prisma.skuStock.findUnique({
      where: { skuId: FLASH_SKU_ID },
    });

    // 4. Negative Stock Check
    const negativeStockRows = await prisma.skuStock.findMany({
      where: { onHand: { lt: 0 } },
    });

    // 5. Redis Availability Key
    const redisStock = await redis.get(REDIS_AVAIL_KEY);

    console.log(`[AUDIT] Total Orders Created:          ${ordersCount}`);
    console.log(`[AUDIT] Total OrderItems Created:      ${orderItemsCount}`);
    console.log(
      `[AUDIT] CONFIRMED Reservations:       ${confirmedReservations}`,
    );
    console.log(`[AUDIT] RESERVED (Pending) Holds:     ${pendingReservations}`);
    console.log(
      `[AUDIT] Postgres SkuStock.onHand:      ${stock?.onHand ?? 'N/A'}`,
    );
    console.log(`[AUDIT] Redis Available Stock:         ${redisStock}`);
    console.log(
      `[AUDIT] Negative Stock Rows Count:     ${negativeStockRows.length}`,
    );

    console.log('\n--- Invariant Verification ---');
    let allPassed = true;

    if (ordersCount === 50) {
      console.log('  PASS: Exactly 50 orders were placed in PostgreSQL.');
    } else {
      console.error(`  FAIL: Expected 50 orders, found ${ordersCount}!`);
      allPassed = false;
    }

    if (stock && stock.onHand === 0) {
      console.log('  PASS: PostgreSQL onHand stock is exactly 0.');
    } else {
      console.error(`  FAIL: Expected onHand = 0, found ${stock?.onHand}!`);
      allPassed = false;
    }

    if (Number(redisStock) === 0) {
      console.log('  PASS: Redis available stock is exactly 0.');
    } else {
      console.error(`  FAIL: Expected Redis stock = 0, found ${redisStock}!`);
      allPassed = false;
    }

    if (negativeStockRows.length === 0) {
      console.log('  PASS: Zero negative stock rows (No overselling).');
    } else {
      console.error('  FAIL: Found negative stock rows!', negativeStockRows);
      allPassed = false;
    }

    console.log('========================================================');
    if (allPassed) {
      console.log(' AUDIT STATUS: ALL CONCURRENCY INVARIANTS PASSED (100%)');
    } else {
      console.log(' AUDIT STATUS: CONCURRENCY INVARIANTS VIOLATED!');
    }
    console.log('========================================================\n');
  } catch (error) {
    console.error('Audit failed:', error);
  } finally {
    await prisma.$disconnect();
    await pool.end();
    await redis.quit();
  }
}

main();
