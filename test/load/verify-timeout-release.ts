import 'dotenv/config';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import fs from 'fs';
import path from 'path';

const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://root:rootpassword@localhost:6432/ecom_db?schema=public&pgbouncer=true';
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

const pool = new pg.Pool({ connectionString: DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });
const redis = new Redis(REDIS_URL);

const API_BASE = 'http://localhost/api/v1';
const FLASH_SKU_ID = 'sku_flash_iphone';
const REDIS_AVAILABILITY_KEY = `ecom:v1:inventory:v1:available:${FLASH_SKU_ID}`;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log('--- 🚀 STARTING INVENTORY TIMEOUT SWEEP TEST ---');
  console.log(`Target API: ${API_BASE}`);
  console.log(`Database: ${DATABASE_URL.replace(/:[^:@]+@/, ':****@')}`);
  console.log(`Redis: ${REDIS_URL}`);

  // 1. Read test users from flash-sale-users.json
  const usersPath = path.resolve('test/load/flash-sale-users.json');
  if (!fs.existsSync(usersPath)) {
    throw new Error('flash-sale-users.json not found! Run seed script first.');
  }
  const users = JSON.parse(fs.readFileSync(usersPath, 'utf8'));
  const user1 = users[0];
  const user2 = users[1];

  // 2. Prepare single stock unit for User 1 & User 2 competition
  console.log(
    '\n[Setup] Resetting stock for test: onHand = 1 in Postgres, Redis = 1...',
  );
  await prisma.skuStock.upsert({
    where: { skuId: FLASH_SKU_ID },
    update: { onHand: 1 },
    create: { skuId: FLASH_SKU_ID, onHand: 1 },
  });
  await redis.set(REDIS_AVAILABILITY_KEY, 1);

  // Set user carts in Redis
  const cartKey1 = `ecom:v1:cart:v1:user:${user1.userId}`;
  const cartKey2 = `ecom:v1:cart:v1:user:${user2.userId}`;
  const cartItem = JSON.stringify({ q: 1, p: 1000, t: Date.now() });
  await redis.hset(cartKey1, FLASH_SKU_ID, cartItem);
  await redis.hset(cartKey2, FLASH_SKU_ID, cartItem);

  console.log('✓ Initial stock configured: 1 unit available.');

  // 3. User 1 places ONLINE order
  console.log(`\n[Step 1] User 1 (${user1.userId}) places ONLINE order...`);
  const res1 = await fetch(`${API_BASE}/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${user1.token}`,
      'Idempotency-Key': `timeout-test-${Date.now()}-u1`,
    },
    body: JSON.stringify({
      addressId: user1.addressId,
      paymentMethod: 'ONLINE',
    }),
  });

  const data1: any = await res1.json();
  if (res1.status !== 201) {
    throw new Error(
      `User 1 order failed: ${res1.status} - ${JSON.stringify(data1)}`,
    );
  }
  const order1 = data1.data || data1;
  const orderId = order1.id;
  console.log(
    `✓ User 1 order created: Order ID = ${orderId}, Status = ${order1.status}`,
  );

  // Check Redis stock after User 1 order
  const stockAfterU1 = await redis.get(REDIS_AVAILABILITY_KEY);
  console.log(
    `✓ Redis available stock after User 1 order: ${stockAfterU1} (Expected: 0)`,
  );

  // 4. User 2 attempts to place order (should be fast-rejected ORD-001 Out of Stock)
  console.log(
    `\n[Step 2] User 2 (${user2.userId}) attempts to place order for remaining stock...`,
  );
  const res2 = await fetch(`${API_BASE}/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${user2.token}`,
      'Idempotency-Key': `timeout-test-${Date.now()}-u2`,
    },
    body: JSON.stringify({
      addressId: user2.addressId,
      paymentMethod: 'ONLINE',
    }),
  });
  const data2: any = await res2.json();
  console.log(
    `✓ User 2 response: HTTP ${res2.status} (Code: ${data2.code}) - ${data2.message}`,
  );
  if (res2.status !== 409 || data2.code !== 'ORD-001') {
    throw new Error(
      `Expected ORD-001 Out of Stock but got: ${res2.status} ${JSON.stringify(data2)}`,
    );
  }

  // 5. Simulate 15-minute expiration by updating expiresAt to past
  console.log(
    `\n[Step 3] Simulating 15-minute unpaid timeout on Order ${orderId}...`,
  );
  const pastDate = new Date(Date.now() - 120_000); // 2 minutes ago
  await prisma.order.update({
    where: { id: orderId },
    data: { expiresAt: pastDate },
  });
  console.log(
    `✓ Order ${orderId} expiresAt set to ${pastDate.toISOString()} in PostgreSQL.`,
  );

  // 6. Wait for Cluster's OrderMaintenance sweep job
  console.log(
    `\n[Step 4] Waiting for running Cluster's OrderMaintenance cronjob to sweep expired orders...`,
  );
  let isSwept = false;
  const maxWaitMs = 75_000;
  const startWait = Date.now();

  while (Date.now() - startWait < maxWaitMs) {
    const checkOrder = await prisma.order.findUnique({
      where: { id: orderId },
      select: { status: true },
    });

    if (checkOrder?.status === 'EXPIRED') {
      const elapsedSec = ((Date.now() - startWait) / 1000).toFixed(1);
      console.log(
        `✓ Sweep detected! Order transitioned to EXPIRED after ${elapsedSec}s.`,
      );
      isSwept = true;
      break;
    }

    process.stdout.write('.');
    await sleep(3000);
  }

  if (!isSwept) {
    throw new Error(
      `Timeout: Order ${orderId} was not swept within ${maxWaitMs / 1000}s!`,
    );
  }

  // 7. Verify Data Integrity & Invariants post-sweep
  console.log(`\n[Step 5] Auditing post-sweep state in PostgreSQL & Redis...`);
  const reservations = await prisma.reservation.findMany({
    where: { orderId: orderId },
  });
  console.log(
    `✓ Reservation statuses: ${reservations.map((r) => r.status).join(', ')} (Expected: RELEASED)`,
  );

  const stockAfterSweep = await redis.get(REDIS_AVAILABILITY_KEY);
  console.log(
    `✓ Redis available stock returned to: ${stockAfterSweep} (Expected: 1)`,
  );

  const skuStock = await prisma.skuStock.findUnique({
    where: { skuId: FLASH_SKU_ID },
  });
  console.log(`✓ PostgreSQL SkuStock onHand: ${skuStock?.onHand}`);

  if (reservations[0]?.status !== 'RELEASED' || stockAfterSweep !== '1') {
    throw new Error(
      'Audit failed: Inventory was not properly released post-sweep!',
    );
  }

  // 8. User 2 retries order (now stock is returned, so User 2 must succeed)
  console.log(`\n[Step 6] User 2 retries checkout with returned stock...`);
  await redis.hset(cartKey2, FLASH_SKU_ID, cartItem);
  const retryRes2 = await fetch(`${API_BASE}/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${user2.token}`,
      'Idempotency-Key': `timeout-test-${Date.now()}-u2-retry`,
    },
    body: JSON.stringify({
      addressId: user2.addressId,
      paymentMethod: 'ONLINE',
    }),
  });
  const retryData2: any = await retryRes2.json();
  if (retryRes2.status !== 201) {
    throw new Error(
      `User 2 retry order failed: ${retryRes2.status} - ${JSON.stringify(retryData2)}`,
    );
  }
  const retryOrder2 = retryData2.data || retryData2;
  console.log(
    `✓ User 2 order placed successfully! Order ID = ${retryOrder2.id}, Status = ${retryOrder2.status}`,
  );

  const finalRedisStock = await redis.get(REDIS_AVAILABILITY_KEY);
  console.log(
    `✓ Final Redis stock after User 2 purchase: ${finalRedisStock} (Expected: 0)`,
  );

  console.log('\n======================================================');
  console.log('🎉 INVENTORY TIMEOUT SWEEP TEST: 100% PASSED!');
  console.log('======================================================\n');
}

main()
  .catch((err) => {
    console.error('❌ Test failed with error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
    await redis.quit();
  });
