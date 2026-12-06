import crypto from 'node:crypto';
import pg from 'pg';
import dotenv from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/client';

dotenv.config();

const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://root:rootpassword@localhost:5432/ecom_db?schema=public';

const pool = new pg.Pool({ connectionString: DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

const REVIEW_PROFILES = [
  // Flagship + top products get varied realistic rating distributions (some >= 4.0, some < 4.0)
  [5, 5, 5, 4, 5, 5],
  [5, 4, 5, 5, 4],
  [5, 5, 4, 5, 3, 5],
  [4, 4, 5, 4],
  [3, 4, 3, 4, 3], // avg 3.4 -> tests minRating=4 exclusion
  [5, 5, 5, 5, 5, 4, 5],
  [2, 3, 4, 3], // avg 3.0 -> tests minRating=4 exclusion
  [4, 5, 4, 5, 4, 5],
];

const POSITIVE_COMMENTS = [
  'Sản phẩm đúng mô tả, đóng gói cẩn thận và giao hàng rất nhanh.',
  'Chất lượng vượt mong đợi trong tầm giá, sẽ tiếp tục ủng hộ shop.',
  'Dùng rất ổn định, hoàn thiện chắc chắn, đáng tiền.',
  'Màu sắc đẹp, đúng phân loại đã đặt, nhận hàng nguyên seal.',
  null, // optional comment skipped
  'Giao hàng đúng hẹn, sản phẩm dùng mượt, không có lỗi vặt.',
  null,
];

const MIXED_COMMENTS = [
  'Sản phẩm dùng tạm ổn, giao hơi chậm một chút nhưng đóng gói kỹ.',
  'Chất lượng khá ổn so với giá tiền, có thể cân nhắc mua lại.',
  null,
  'Tạm được, đáp ứng nhu cầu cơ bản hằng ngày.',
];

function deterministicUuid(seed) {
  const hash = crypto.createHash('sha256').update(seed).digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `4${hash.slice(13, 16)}`,
    `a${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join('-');
}

function formatVariantLabel(attributes) {
  if (!attributes || typeof attributes !== 'object') return null;
  const parts = Object.entries(attributes)
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
    .map(([k, v]) => `${k}: ${String(v).trim()}`);
  if (parts.length === 0) return null;
  const joined = parts.join(' · ');
  return joined.length > 255 ? joined.slice(0, 252) + '...' : joined;
}

function pickComment(rating, index) {
  if (rating >= 4) {
    return POSITIVE_COMMENTS[index % POSITIVE_COMMENTS.length];
  }
  return MIXED_COMMENTS[index % MIXED_COMMENTS.length];
}

async function main() {
  console.log('[SeedReviews] Connecting to PostgreSQL...');
  await prisma.$connect();

  const customers = await prisma.user.findMany({
    where: { role: 'CUSTOMER', status: 'ACTIVE' },
    select: { id: true, displayName: true },
    orderBy: { createdAt: 'asc' },
  });

  if (customers.length === 0) {
    throw new Error('No ACTIVE CUSTOMER users found. Run seed users/admin first.');
  }

  const flagshipProducts = await prisma.product.findMany({
    where: {
      status: 'PUBLISHED',
      id: { not: { startsWith: 'seed_prod_gen_' } },
      skus: { some: {} },
    },
    include: { skus: true },
    orderBy: { createdAt: 'desc' },
  });

  const newestProducts = await prisma.product.findMany({
    where: {
      status: 'PUBLISHED',
      id: { startsWith: 'seed_prod_gen_' },
      skus: { some: {} },
    },
    include: { skus: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 28,
  });

  // Leave the last 4 of newestProducts unreviewed so store also shows products with 0 reviews
  const targetProducts = [
    ...flagshipProducts,
    ...newestProducts.slice(0, 24),
  ];

  console.log(
    `[SeedReviews] Seeding verified-purchase reviews for ${targetProducts.length} products across ${customers.length} customer accounts...`,
  );

  let createdOrders = 0;
  let createdReviews = 0;
  const touchedProductIds = new Set();

  for (let pIdx = 0; pIdx < targetProducts.length; pIdx++) {
    const product = targetProducts[pIdx];
    const profile = REVIEW_PROFILES[pIdx % REVIEW_PROFILES.length];

    for (let rIdx = 0; rIdx < profile.length; rIdx++) {
      const rating = profile[rIdx];
      const customer = customers[(pIdx + rIdx) % customers.length];
      const sku = product.skus[rIdx % product.skus.length];

      const idempotencyKey = `seed-rev-${product.id}-${rIdx}`;
      const orderId = deterministicUuid(`order:${idempotencyKey}`);
      const orderItemId = deterministicUuid(`orderItem:${idempotencyKey}`);
      const reviewId = `rev_${crypto
        .createHash('sha256')
        .update(`review:${idempotencyKey}`)
        .digest('hex')
        .slice(0, 18)}`;

      const daysAgo = (pIdx % 12) + rIdx + 1;
      const deliveredAt = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
      const createdAt = new Date(deliveredAt.getTime() + 3600 * 1000);
      const unitPrice = Number(sku.price);

      const existingOrder = await prisma.order.findUnique({
        where: { id: orderId },
        select: { id: true },
      });

      if (!existingOrder) {
        await prisma.order.create({
          data: {
            id: orderId,
            userId: customer.id,
            idempotencyKey,
            paymentMethod: 'COD',
            status: 'DELIVERED',
            total: new Prisma.Decimal(unitPrice),
            shippingFee: new Prisma.Decimal(0),
            discountAmount: new Prisma.Decimal(0),
            shippingAddress: {
              recipientName: customer.displayName || 'Khách hàng',
              phone: '0901234567',
              provinceCode: '79',
              provinceName: 'TP. Hồ Chí Minh',
              wardCode: '26734',
              wardName: 'Phường Bến Nghé',
              street: '123 Lê Lợi',
            },
            expiresAt: deliveredAt,
            confirmedAt: deliveredAt,
            shippedAt: deliveredAt,
            deliveredAt,
            createdAt: deliveredAt,
            items: {
              create: {
                id: orderItemId,
                skuId: sku.id,
                productName: product.name,
                thumbnail: sku.imageUrl ?? product.thumbnail,
                attributes: sku.attributes ?? {},
                unitPrice: new Prisma.Decimal(unitPrice),
                quantity: 1,
                lineTotal: new Prisma.Decimal(unitPrice),
              },
            },
          },
        });
        createdOrders++;
      }

      const existingReview = await prisma.productReview.findUnique({
        where: { orderItemId },
        select: { id: true },
      });

      if (!existingReview) {
        await prisma.productReview.create({
          data: {
            id: reviewId,
            productId: product.id,
            orderItemId,
            userId: customer.id,
            authorName: (customer.displayName || 'Khách hàng').slice(0, 120),
            variantLabel: formatVariantLabel(sku.attributes),
            rating,
            comment: pickComment(rating, pIdx + rIdx),
            createdAt,
          },
        });
        createdReviews++;
      }

      touchedProductIds.add(product.id);
    }
  }

  // Recalculate ratingAvg & reviewCount accurately from ProductReview table
  for (const productId of touchedProductIds) {
    const agg = await prisma.productReview.aggregate({
      where: { productId },
      _avg: { rating: true },
      _count: { _all: true },
    });
    const reviewCount = agg._count._all;
    const ratingAvg =
      reviewCount > 0 ? Number((agg._avg.rating ?? 0).toFixed(2)) : 0;

    await prisma.product.update({
      where: { id: productId },
      data: {
        ratingAvg: new Prisma.Decimal(ratingAvg),
        reviewCount,
      },
    });
  }

  console.log(
    `[SeedReviews] Done! Created ${createdOrders} DELIVERED seed orders, ${createdReviews} reviews, and updated ${touchedProductIds.size} products.`,
  );
}

main()
  .catch((err) => {
    console.error('[SeedReviews] Failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
