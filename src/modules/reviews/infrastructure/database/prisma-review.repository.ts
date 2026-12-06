import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CoreErrorCodes,
  DomainException,
  PrismaService,
  ReviewErrorCodes,
} from '@/core/index.js';
import { productUpdatedEvent } from '@/modules/catalog/domain/events/product-events.js';
import {
  ProductReview,
  type CreateReviewContext,
  type CreateReviewPersistenceResult,
  type IReviewRepository,
  type ListProductReviewsCriteria,
  type OrderReviewStatusResult,
  type ProductReviewPage,
  type ProductReviewSummary,
  type RatingBreakdown,
} from '../../domain/index.js';

@Injectable()
export class PrismaReviewRepository implements IReviewRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findCreateContext(
    orderId: string,
    skuId: string,
  ): Promise<CreateReviewContext | null> {
    const orderItem = await this.prisma.orderItem.findUnique({
      where: {
        orderId_skuId: { orderId, skuId },
      },
      select: {
        id: true,
        skuId: true,
        attributes: true,
        order: {
          select: {
            userId: true,
            status: true,
            user: {
              select: { displayName: true },
            },
          },
        },
      },
    });

    if (!orderItem) return null;

    const sku = await this.prisma.sku.findUnique({
      where: { id: skuId },
      select: {
        productId: true,
        product: { select: { status: true } },
      },
    });

    const productId =
      sku && sku.product.status === 'PUBLISHED' ? sku.productId : null;

    return {
      orderItemId: orderItem.id,
      orderStatus: orderItem.order.status,
      orderUserId: orderItem.order.userId,
      skuId: orderItem.skuId,
      productId,
      attributes:
        orderItem.attributes && typeof orderItem.attributes === 'object'
          ? (orderItem.attributes as Record<string, unknown>)
          : null,
      authorName: orderItem.order.user.displayName ?? null,
    };
  }

  async createAndRecalculate(
    review: ProductReview,
  ): Promise<CreateReviewPersistenceResult> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.productReview.create({
          data: {
            id: review.id,
            productId: review.productId,
            orderItemId: review.orderItemId,
            userId: review.userId,
            authorName: review.authorName,
            variantLabel: review.variantLabel,
            rating: review.rating,
            comment: review.comment,
            createdAt: review.createdAt,
          },
        });

        const agg = await tx.productReview.aggregate({
          where: { productId: review.productId },
          _avg: { rating: true },
          _count: { _all: true },
        });

        const reviewCount = agg._count._all;
        const ratingAvg =
          reviewCount > 0 ? Number((agg._avg.rating ?? 0).toFixed(2)) : 0;

        const updatedProduct = await tx.product.update({
          where: { id: review.productId },
          data: {
            ratingAvg: new Prisma.Decimal(ratingAvg),
            reviewCount,
          },
          select: { slug: true },
        });

        const eventDraft = productUpdatedEvent(review.productId);
        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            type: eventDraft.type,
            aggregateId: eventDraft.aggregateId,
            payload: eventDraft.payload as Prisma.InputJsonValue,
          },
        });

        return {
          review: this.toDomain(created),
          ratingAvg,
          reviewCount,
          productSlug: updatedProduct.slug,
        };
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new DomainException(ReviewErrorCodes.ALREADY_REVIEWED);
      }
      throw error;
    }
  }

  async getProductSummary(
    productId: string,
  ): Promise<ProductReviewSummary | null> {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, status: 'PUBLISHED' },
      select: { ratingAvg: true, reviewCount: true },
    });

    if (!product) return null;

    const grouped = await this.prisma.productReview.groupBy({
      by: ['rating'],
      where: { productId },
      _count: { _all: true },
    });

    const breakdown: RatingBreakdown = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const row of grouped) {
      if (row.rating >= 1 && row.rating <= 5) {
        breakdown[row.rating as keyof RatingBreakdown] = row._count._all;
      }
    }

    return {
      ratingAvg: Number(product.ratingAvg),
      reviewCount: product.reviewCount,
      breakdown,
    };
  }

  async listByProductKeyset(
    criteria: ListProductReviewsCriteria,
  ): Promise<ProductReviewPage> {
    const andFilters: Prisma.ProductReviewWhereInput[] = [
      { productId: criteria.productId },
    ];

    if (criteria.rating !== undefined) {
      andFilters.push({ rating: criteria.rating });
    }

    if (criteria.cursor) {
      if (criteria.sort === 'newest') {
        andFilters.push({
          OR: [
            { createdAt: { lt: criteria.cursor.createdAt } },
            {
              createdAt: criteria.cursor.createdAt,
              id: { lt: criteria.cursor.id },
            },
          ],
        });
      } else {
        const anchor = await this.prisma.productReview.findFirst({
          where: { id: criteria.cursor.id, productId: criteria.productId },
          select: { rating: true, createdAt: true, id: true },
        });
        if (!anchor) {
          throw new DomainException(
            CoreErrorCodes.VALIDATION_ERROR,
            'Mã con trỏ (cursor) không hợp lệ',
          );
        }
        const ratingOp = criteria.sort === 'rating_desc' ? 'lt' : 'gt';
        andFilters.push({
          OR: [
            { rating: { [ratingOp]: anchor.rating } },
            {
              rating: anchor.rating,
              createdAt: { lt: anchor.createdAt },
            },
            {
              rating: anchor.rating,
              createdAt: anchor.createdAt,
              id: { lt: anchor.id },
            },
          ],
        });
      }
    }

    const orderBy: Prisma.ProductReviewOrderByWithRelationInput[] =
      criteria.sort === 'newest'
        ? [{ createdAt: 'desc' }, { id: 'desc' }]
        : [
            { rating: criteria.sort === 'rating_desc' ? 'desc' : 'asc' },
            { createdAt: 'desc' },
            { id: 'desc' },
          ];

    const rows = await this.prisma.productReview.findMany({
      where: { AND: andFilters },
      orderBy,
      take: criteria.limit + 1,
    });

    const hasMore = rows.length > criteria.limit;
    const items = rows
      .slice(0, criteria.limit)
      .map((row) => this.toDomain(row));
    return { items, hasMore };
  }

  async getOrderReviewStatus(
    orderId: string,
  ): Promise<OrderReviewStatusResult> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        userId: true,
        status: true,
        items: {
          select: {
            skuId: true,
            review: true,
          },
        },
      },
    });

    if (!order) {
      return {
        orderFound: false,
        orderUserId: null,
        orderStatus: null,
        items: [],
      };
    }

    return {
      orderFound: true,
      orderUserId: order.userId,
      orderStatus: order.status,
      items: order.items.map((item) => ({
        skuId: item.skuId,
        reviewed: Boolean(item.review),
        review: item.review ? this.toDomain(item.review) : null,
      })),
    };
  }

  private toDomain(row: {
    id: string;
    productId: string;
    orderItemId: string;
    userId: string;
    authorName: string;
    variantLabel: string | null;
    rating: number;
    comment: string | null;
    createdAt: Date;
  }): ProductReview {
    return ProductReview.reconstitute({
      id: row.id,
      productId: row.productId,
      orderItemId: row.orderItemId,
      userId: row.userId,
      authorName: row.authorName,
      variantLabel: row.variantLabel,
      rating: row.rating,
      comment: row.comment,
      createdAt: row.createdAt,
    });
  }
}
