import { Inject, Injectable } from '@nestjs/common';
import { Prisma, ReservationStatus } from '@prisma/client';
import {
  PrismaService,
  toAdminPage,
  parseNumberedPagination,
  CsvUtil,
  InventoryErrorCodes,
  type PagedResult,
} from '@/core/index.js';
import {
  InventoryDomainException,
  type IAvailabilityStore,
} from '../../domain/index.js';
import {
  AdminAdjustStockDto,
  AdminInventoryItemDto,
  AdminInventoryStatsDto,
  AdminListInventoryQueryDto,
  InventoryStockFilter,
} from '../../presentation/dtos/admin-inventory.dto.js';

export const LOW_STOCK_THRESHOLD = 10;

@Injectable()
export class AdminInventoryService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject('IAvailabilityStore')
    private readonly availabilityStore: IAvailabilityStore,
  ) {}

  async listInventory(
    query: AdminListInventoryQueryDto,
  ): Promise<PagedResult<AdminInventoryItemDto>> {
    const { page, limit, skip } = parseNumberedPagination(query);

    const where: Prisma.SkuWhereInput = {};

    if (query.q) {
      const search = query.q.trim();
      where.OR = [
        { skuCode: { contains: search, mode: 'insensitive' } },
        { product: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    if (!query.status) {
      const [skus, total] = await Promise.all([
        this.prisma.sku.findMany({
          where,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
          include: {
            product: {
              select: {
                id: true,
                name: true,
              },
            },
            stock: true,
            reservations: {
              where: { status: ReservationStatus.RESERVED },
              select: { qty: true },
            },
          },
        }),
        this.prisma.sku.count({ where }),
      ]);

      const items: AdminInventoryItemDto[] = skus.map((sku) => {
        const totalStock = sku.stock?.onHand ?? 0;
        const reserved = (sku.reservations || []).reduce(
          (sum, r) => sum + r.qty,
          0,
        );
        const available = Math.max(0, totalStock - reserved);

        return {
          id: sku.id,
          skuCode: sku.skuCode,
          productId: sku.productId,
          productName: sku.product?.name || 'Sản phẩm',
          totalStock,
          reserved,
          available,
          price: Number(sku.price),
        };
      });

      return toAdminPage(items, {
        page,
        limit,
        total,
      });
    }

    const skus = await this.prisma.sku.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        product: {
          select: {
            id: true,
            name: true,
          },
        },
        stock: true,
        reservations: {
          where: { status: ReservationStatus.RESERVED },
          select: { qty: true },
        },
      },
    });

    let items: AdminInventoryItemDto[] = skus.map((sku) => {
      const totalStock = sku.stock?.onHand ?? 0;
      const reserved = (sku.reservations || []).reduce(
        (sum, r) => sum + r.qty,
        0,
      );
      const available = Math.max(0, totalStock - reserved);

      return {
        id: sku.id,
        skuCode: sku.skuCode,
        productId: sku.productId,
        productName: sku.product?.name || 'Sản phẩm',
        totalStock,
        reserved,
        available,
        price: Number(sku.price),
      };
    });

    if (query.status === InventoryStockFilter.OUT) {
      items = items.filter((it) => it.available === 0);
    } else if (query.status === InventoryStockFilter.LOW) {
      items = items.filter(
        (it) => it.available > 0 && it.available <= LOW_STOCK_THRESHOLD,
      );
    }

    const total = items.length;
    const startIndex = (page - 1) * limit;
    const paginatedItems = items.slice(startIndex, startIndex + limit);

    return toAdminPage(paginatedItems, {
      page,
      limit,
      total,
    });
  }

  async getInventoryStats(): Promise<AdminInventoryStatsDto> {
    const skus = await this.prisma.sku.findMany({
      include: {
        stock: true,
        reservations: {
          where: { status: ReservationStatus.RESERVED },
          select: { qty: true },
        },
      },
    });

    let totalStock = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;

    for (const sku of skus) {
      const onHand = sku.stock?.onHand ?? 0;
      totalStock += onHand;

      const reserved = (sku.reservations || []).reduce(
        (sum, r) => sum + r.qty,
        0,
      );
      const available = Math.max(0, onHand - reserved);

      if (available === 0) {
        outOfStockCount++;
      } else if (available <= LOW_STOCK_THRESHOLD) {
        lowStockCount++;
      }
    }

    return {
      totalSkus: skus.length,
      totalStock,
      lowStockCount,
      outOfStockCount,
    };
  }

  async adjustStock(
    skuId: string,
    dto: AdminAdjustStockDto,
  ): Promise<AdminInventoryItemDto> {
    const sku = await this.prisma.sku.findUnique({
      where: { id: skuId },
      include: {
        product: { select: { id: true, name: true } },
        stock: true,
        reservations: {
          where: { status: ReservationStatus.RESERVED },
          select: { qty: true },
        },
      },
    });

    if (!sku) {
      throw new InventoryDomainException(
        InventoryErrorCodes.SKU_NOT_FOUND,
        `SKU ${skuId} not found`,
      );
    }

    const reserved = (sku.reservations || []).reduce(
      (sum, r) => sum + r.qty,
      0,
    );

    if (dto.totalStock < reserved) {
      throw new InventoryDomainException(
        InventoryErrorCodes.INVALID_STOCK_ADJUSTMENT,
        `Total stock (${dto.totalStock}) cannot be less than currently reserved quantity (${reserved})`,
      );
    }

    const updatedStock = await this.prisma.skuStock.upsert({
      where: { skuId },
      update: { onHand: dto.totalStock },
      create: { skuId, onHand: dto.totalStock },
    });

    // Invalidate availability store in Redis so the next read rebuilds fresh count
    try {
      await this.availabilityStore.delete([skuId]);
    } catch {
      // Non-critical if cache delete fails, rebuild will handle it
    }

    const available = Math.max(0, updatedStock.onHand - reserved);

    return {
      id: sku.id,
      skuCode: sku.skuCode,
      productId: sku.productId,
      productName: sku.product?.name || 'Sản phẩm',
      totalStock: updatedStock.onHand,
      reserved,
      available,
      price: Number(sku.price),
    };
  }

  async exportInventoryCsv(
    query: Partial<AdminListInventoryQueryDto> = {},
  ): Promise<string> {
    const where: Prisma.SkuWhereInput = {};

    if (query.q) {
      const search = query.q.trim();
      where.OR = [
        { skuCode: { contains: search, mode: 'insensitive' } },
        { product: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const skus = await this.prisma.sku.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        product: { select: { id: true, name: true } },
        stock: true,
        reservations: {
          where: { status: ReservationStatus.RESERVED },
          select: { qty: true },
        },
      },
    });

    let items = skus.map((sku) => {
      const totalStock = sku.stock?.onHand ?? 0;
      const reserved = (sku.reservations || []).reduce(
        (sum, r) => sum + r.qty,
        0,
      );
      const available = Math.max(0, totalStock - reserved);

      return {
        skuCode: sku.skuCode,
        productName: sku.product?.name || 'Sản phẩm',
        totalStock,
        reserved,
        available,
        price: Number(sku.price),
      };
    });

    if (query.status === InventoryStockFilter.OUT) {
      items = items.filter((it) => it.available === 0);
    } else if (query.status === InventoryStockFilter.LOW) {
      items = items.filter(
        (it) => it.available > 0 && it.available <= LOW_STOCK_THRESHOLD,
      );
    }

    const header = [
      'Mã SKU',
      'Tên sản phẩm',
      'Tồn thực tế',
      'Đang giữ chỗ',
      'Khả dụng',
      'Đơn giá',
    ];

    const rows = items.map((it) => [
      it.skuCode,
      it.productName,
      it.totalStock,
      it.reserved,
      it.available,
      it.price,
    ]);

    return CsvUtil.buildCsv(header, rows);
  }
}
