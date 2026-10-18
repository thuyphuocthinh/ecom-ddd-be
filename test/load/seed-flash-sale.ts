import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, UserRole, UserStatus } from '@prisma/client';
import { Redis } from 'ioredis';
import { JwtService } from '@nestjs/jwt';
import * as fs from 'fs';
import * as path from 'path';
import dotenv from 'dotenv';

dotenv.config();

const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://root:rootpassword@localhost:6432/ecom_db?schema=public&pgbouncer=true';
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const JWT_SECRET =
  process.env.JWT_ACCESS_SECRET || 'dev-secret-key-at-least-32-chars-long';

const TOTAL_USERS = 1000;
const FLASH_STOCK = 50;
const FLASH_PRICE = 1000;

const FLASH_CAT_ID = 'cat_flash_sale';
const FLASH_PROD_ID = 'prod_flash_iphone';
const FLASH_SKU_ID = 'sku_flash_iphone';
const FLASH_SKU_CODE = 'SKU-FLASH-IPH15-TIT';

const REDIS_AVAIL_KEY = `ecom:v1:inventory:v1:available:${FLASH_SKU_ID}`;
const USERS_OUTPUT_FILE = path.resolve('test/load/flash-sale-users.json');

async function main() {
  console.log('--- Phase 1: Seeding Flash Sale Test Data ---');
  console.log(`PostgreSQL: ${DATABASE_URL.replace(/:[^:@]+@/, ':****@')}`);
  console.log(`Redis: ${REDIS_URL}`);
  console.log(`Stock: ${FLASH_STOCK} units | Test Users: ${TOTAL_USERS}`);

  // Setup Postgres via Prisma
  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });
  await prisma.$connect();

  // Setup Redis
  const redis = new Redis(REDIS_URL);
  const jwtService = new JwtService({ secret: JWT_SECRET });

  try {
    console.log('\n[1/5] Cleaning up existing flash sale test records...');

    // 1. Clean Redis keys
    await redis.del(REDIS_AVAIL_KEY);
    const existingCartKeys = await redis.keys(
      'ecom:v1:cart:v1:user:user_flash_*',
    );
    if (existingCartKeys.length > 0) {
      const p = redis.pipeline();
      for (const k of existingCartKeys) p.del(k);
      await p.exec();
    }
    const existingLockKeys = await redis.keys('order:place:user_flash_*');
    if (existingLockKeys.length > 0) {
      const p = redis.pipeline();
      for (const k of existingLockKeys) p.del(k);
      await p.exec();
    }

    // 2. Clean Postgres data
    await prisma.orderItem.deleteMany({
      where: { skuId: FLASH_SKU_ID },
    });
    await prisma.reservation.deleteMany({
      where: { skuId: FLASH_SKU_ID },
    });
    await prisma.order.deleteMany({
      where: { userId: { startsWith: 'user_flash_' } },
    });
    await prisma.address.deleteMany({
      where: { userId: { startsWith: 'user_flash_' } },
    });
    await prisma.user.deleteMany({
      where: { id: { startsWith: 'user_flash_' } },
    });
    await prisma.skuStock.deleteMany({
      where: { skuId: FLASH_SKU_ID },
    });
    await prisma.sku.deleteMany({
      where: { id: FLASH_SKU_ID },
    });
    await prisma.product.deleteMany({
      where: { id: FLASH_PROD_ID },
    });

    console.log('\n[2/5] Creating Category, Location, Product and SKU...');

    // Category
    await prisma.category.upsert({
      where: { id: FLASH_CAT_ID },
      update: {},
      create: {
        id: FLASH_CAT_ID,
        name: 'Flash Sale 1K',
        path: `/${FLASH_CAT_ID}/`,
        isActive: true,
      },
    });

    // Location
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

    // Product & SKU
    await prisma.product.create({
      data: {
        id: FLASH_PROD_ID,
        categoryId: FLASH_CAT_ID,
        name: 'Flash Sale iPhone 15 Pro Max 1K',
        description:
          'Sản phẩm thử nghiệm chịu tải Flash Sale Write Path Concurrency',
        status: 'PUBLISHED',
        minPrice: FLASH_PRICE,
      },
    });

    await prisma.sku.create({
      data: {
        id: FLASH_SKU_ID,
        productId: FLASH_PROD_ID,
        price: FLASH_PRICE,
        compareAtPrice: 34990000,
        skuCode: FLASH_SKU_CODE,
        attributes: { color: 'Titanium Tự Nhiên', storage: '256GB' },
      },
    });

    await prisma.skuStock.create({
      data: {
        skuId: FLASH_SKU_ID,
        onHand: FLASH_STOCK,
      },
    });

    console.log('\n[3/5] Setting Redis stock availability...');
    await redis.set(REDIS_AVAIL_KEY, FLASH_STOCK.toString());
    const redisStock = await redis.get(REDIS_AVAIL_KEY);
    console.log(`Redis stock set for ${REDIS_AVAIL_KEY}: ${redisStock} units`);

    console.log(
      `\n[4/5] Batch inserting ${TOTAL_USERS} test users and addresses...`,
    );

    const usersData: Array<{
      id: string;
      role: UserRole;
      status: UserStatus;
      displayName: string;
    }> = [];

    const addressesData: Array<{
      id: string;
      userId: string;
      recipientName: string;
      phone: string;
      provinceCode: string;
      provinceName: string;
      wardCode: string;
      wardName: string;
      street: string;
      isDefault: boolean;
    }> = [];

    const k6Users: Array<{
      userId: string;
      addressId: string;
      token: string;
    }> = [];

    const now = Date.now();
    const redisPipeline = redis.pipeline();

    for (let i = 1; i <= TOTAL_USERS; i++) {
      const pad = String(i).padStart(4, '0');
      const userId = `user_flash_${pad}`;
      const addressId = `addr_flash_${pad}`;

      usersData.push({
        id: userId,
        role: UserRole.CUSTOMER,
        status: UserStatus.ACTIVE,
        displayName: `Flash Buyer ${pad}`,
      });

      addressesData.push({
        id: addressId,
        userId,
        recipientName: `Người Mua ${pad}`,
        phone: `0901${String(i).padStart(6, '0')}`,
        provinceCode: '97',
        provinceName: 'Tỉnh Thử Nghiệm',
        wardCode: '97001',
        wardName: 'Phường Thử Nghiệm',
        street: `${i} Đường Flash Sale`,
        isDefault: true,
      });

      // Cart line in Redis
      const cartKey = `ecom:v1:cart:v1:user:${userId}`;
      const cartLine = JSON.stringify({
        q: 1,
        p: FLASH_PRICE,
        t: now,
      });
      redisPipeline.hset(cartKey, FLASH_SKU_ID, cartLine);
      redisPipeline.expire(cartKey, 86400);

      // Pre-mint JWT access token (2 hours TTL)
      const token = jwtService.sign({
        sub: userId,
        role: 'CUSTOMER',
        ver: 0,
        sid: `sess_${userId}`,
      });

      k6Users.push({
        userId,
        addressId,
        token,
      });
    }

    // Chunked batch insert into Postgres (batches of 200)
    const BATCH_SIZE = 200;
    for (let i = 0; i < usersData.length; i += BATCH_SIZE) {
      const userChunk = usersData.slice(i, i + BATCH_SIZE);
      await prisma.user.createMany({ data: userChunk });
    }
    console.log(`Inserted ${usersData.length} User records.`);

    for (let i = 0; i < addressesData.length; i += BATCH_SIZE) {
      const addrChunk = addressesData.slice(i, i + BATCH_SIZE);
      await prisma.address.createMany({ data: addrChunk });
    }
    console.log(`Inserted ${addressesData.length} Address records.`);

    console.log('Flushing Redis cart pipeline...');
    await redisPipeline.exec();
    console.log(`Populated ${TOTAL_USERS} carts in Redis.`);

    console.log(
      `\n[5/5] Writing K6 test users dataset to ${USERS_OUTPUT_FILE}...`,
    );
    fs.writeFileSync(
      USERS_OUTPUT_FILE,
      JSON.stringify(k6Users, null, 2),
      'utf-8',
    );
    console.log(`Saved ${k6Users.length} user credentials to JSON.`);

    console.log('\n======================================================');
    console.log(' FLASH SALE TEST ENVIRONMENT READY');
    console.log('======================================================');
    console.log(
      `Product:       Flash Sale iPhone 15 Pro Max 1K (${FLASH_PROD_ID})`,
    );
    console.log(
      `SKU ID:        ${FLASH_SKU_ID} (Price: ${FLASH_PRICE.toLocaleString('vi-VN')} VND)`,
    );
    console.log(`Postgres Stock: ${FLASH_STOCK} onHand`);
    console.log(`Redis Stock:    ${redisStock} available`);
    console.log(
      `Active Users:   ${k6Users.length} ready in test/load/flash-sale-users.json`,
    );
    console.log('======================================================\n');
  } catch (error) {
    console.error('Failed to seed flash sale data:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
    await pool.end();
    await redis.quit();
  }
}

main();
