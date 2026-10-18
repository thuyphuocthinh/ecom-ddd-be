import { Injectable } from '@nestjs/common';
import { Prisma, VoucherType, OrderStatus } from '@prisma/client';
import {
  PrismaService,
  toAdminPage,
  parseNumberedPagination,
  VoucherErrorCodes,
  type PagedResult,
} from '@/core/index.js';
import { VoucherStatus, VoucherDomainException } from '../../domain/index.js';
import {
  AdminCreateVoucherDto,
  AdminListVouchersQueryDto,
  AdminUpdateVoucherDto,
  AdminVoucherKpisDto,
  AdminVoucherResponseDto,
} from '../../presentation/dtos/admin-voucher.dto.js';

@Injectable()
export class AdminVoucherService {
  constructor(private readonly prisma: PrismaService) {}

  private computeStatus(v: {
    active: boolean;
    startsAt: Date;
    endsAt: Date;
  }): VoucherStatus {
    if (!v.active) return VoucherStatus.DISABLED;
    const now = new Date();
    if (now < v.startsAt) return VoucherStatus.UPCOMING;
    if (now > v.endsAt) return VoucherStatus.EXPIRED;
    return VoucherStatus.ACTIVE;
  }

  private mapToDto(
    v: {
      id: string;
      code: string;
      name: string;
      type: VoucherType;
      value: Prisma.Decimal;
      maxDiscount: Prisma.Decimal | null;
      minOrderValue: Prisma.Decimal;
      totalLimit: number;
      perUserLimit: number;
      startsAt: Date;
      endsAt: Date;
      active: boolean;
      createdAt: Date;
      _count?: { orders: number };
    },
    usedCountOverride?: number,
  ): AdminVoucherResponseDto {
    return {
      id: v.id,
      code: v.code,
      name: v.name,
      discountType: v.type,
      discountValue: Number(v.value),
      maxDiscountAmount: v.maxDiscount ? Number(v.maxDiscount) : undefined,
      minOrderValue: Number(v.minOrderValue),
      usageLimit: v.totalLimit,
      usagePerUser: v.perUserLimit,
      usedCount: usedCountOverride ?? v._count?.orders ?? 0,
      startDate: v.startsAt.toISOString(),
      endDate: v.endsAt.toISOString(),
      status: this.computeStatus(v),
      scope: 'ALL',
      createdAt: v.createdAt.toISOString(),
    };
  }

  async listVouchers(
    query: AdminListVouchersQueryDto,
  ): Promise<PagedResult<AdminVoucherResponseDto>> {
    const { page, limit, skip } = parseNumberedPagination(query);

    const where: Prisma.VoucherWhereInput = {};

    if (query.type) {
      where.type = query.type;
    }

    if (query.q) {
      const search = query.q.trim();
      where.OR = [
        { code: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (query.status) {
      const now = new Date();
      if (query.status === VoucherStatus.ACTIVE) {
        where.active = true;
        where.startsAt = { lte: now };
        where.endsAt = { gte: now };
      } else if (query.status === VoucherStatus.UPCOMING) {
        where.active = true;
        where.startsAt = { gt: now };
      } else if (query.status === VoucherStatus.EXPIRED) {
        where.active = true;
        where.endsAt = { lt: now };
      } else if (query.status === VoucherStatus.DISABLED) {
        where.active = false;
      }
    }

    const [vouchers, total] = await Promise.all([
      this.prisma.voucher.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          _count: {
            select: {
              orders: {
                where: {
                  status: {
                    notIn: [OrderStatus.CANCELLED, OrderStatus.EXPIRED],
                  },
                },
              },
            },
          },
        },
      }),
      this.prisma.voucher.count({ where }),
    ]);

    const data = vouchers.map((v) => this.mapToDto(v));

    return toAdminPage(data, {
      page,
      limit,
      total,
    });
  }

  async getVoucherKpis(): Promise<AdminVoucherKpisDto> {
    const now = new Date();
    const [activeCount, orderStats] = await Promise.all([
      this.prisma.voucher.count({
        where: {
          active: true,
          startsAt: { lte: now },
          endsAt: { gte: now },
        },
      }),
      this.prisma.order.aggregate({
        where: {
          voucherId: { not: null },
          status: {
            in: [
              OrderStatus.CONFIRMED,
              OrderStatus.SHIPPING,
              OrderStatus.DELIVERED,
            ],
          },
        },
        _count: { id: true },
        _sum: {
          total: true,
          discountAmount: true,
        },
      }),
    ]);

    return {
      activeCount,
      totalUsedCount: orderStats._count.id,
      totalRevenueDriven: Number(orderStats._sum.total || 0),
      totalDiscountAmount: Number(orderStats._sum.discountAmount || 0),
    };
  }

  async getVoucherById(id: string): Promise<AdminVoucherResponseDto> {
    const voucher = await this.prisma.voucher.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            orders: {
              where: {
                status: {
                  notIn: [OrderStatus.CANCELLED, OrderStatus.EXPIRED],
                },
              },
            },
          },
        },
      },
    });

    if (!voucher) {
      throw new VoucherDomainException(
        VoucherErrorCodes.NOT_FOUND,
        `Voucher ${id} not found`,
      );
    }

    return this.mapToDto(voucher);
  }

  async createVoucher(
    dto: AdminCreateVoucherDto,
  ): Promise<AdminVoucherResponseDto> {
    const existing = await this.prisma.voucher.findUnique({
      where: { code: dto.code.toUpperCase() },
    });
    if (existing) {
      throw new VoucherDomainException(
        VoucherErrorCodes.CODE_ALREADY_EXISTS,
        `Voucher with code ${dto.code} already exists`,
      );
    }

    const created = await this.prisma.voucher.create({
      data: {
        id: crypto.randomUUID(),
        code: dto.code.toUpperCase(),
        name: dto.name,
        type: dto.type,
        value: new Prisma.Decimal(dto.value),
        maxDiscount: dto.maxDiscount
          ? new Prisma.Decimal(dto.maxDiscount)
          : null,
        minOrderValue: new Prisma.Decimal(dto.minOrderValue ?? 0),
        totalLimit: dto.totalLimit,
        perUserLimit: dto.perUserLimit ?? 1,
        startsAt: new Date(dto.startsAt),
        endsAt: new Date(dto.endsAt),
        active: dto.active ?? true,
      },
    });

    return this.mapToDto(created, 0);
  }

  async updateVoucher(
    id: string,
    dto: AdminUpdateVoucherDto,
  ): Promise<AdminVoucherResponseDto> {
    const existing = await this.prisma.voucher.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new VoucherDomainException(
        VoucherErrorCodes.NOT_FOUND,
        `Voucher ${id} not found`,
      );
    }

    const updated = await this.prisma.voucher.update({
      where: { id },
      data: {
        name: dto.name,
        type: dto.type,
        value:
          dto.value !== undefined ? new Prisma.Decimal(dto.value) : undefined,
        maxDiscount:
          dto.maxDiscount !== undefined
            ? dto.maxDiscount !== null
              ? new Prisma.Decimal(dto.maxDiscount)
              : null
            : undefined,
        minOrderValue:
          dto.minOrderValue !== undefined
            ? new Prisma.Decimal(dto.minOrderValue)
            : undefined,
        totalLimit: dto.totalLimit,
        perUserLimit: dto.perUserLimit,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : undefined,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : undefined,
        active: dto.active,
      },
      include: {
        _count: {
          select: {
            orders: {
              where: {
                status: {
                  notIn: [OrderStatus.CANCELLED, OrderStatus.EXPIRED],
                },
              },
            },
          },
        },
      },
    });

    return this.mapToDto(updated);
  }

  async updateVoucherStatus(
    id: string,
    active: boolean,
  ): Promise<AdminVoucherResponseDto> {
    return this.updateVoucher(id, { active });
  }

  async deleteVoucher(id: string): Promise<void> {
    const existing = await this.prisma.voucher.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new VoucherDomainException(
        VoucherErrorCodes.NOT_FOUND,
        `Voucher ${id} not found`,
      );
    }

    const orderCount = await this.prisma.order.count({
      where: { voucherId: id },
    });
    if (orderCount > 0) {
      throw new VoucherDomainException(
        VoucherErrorCodes.HAS_ORDERS,
        'Cannot delete voucher that has already been used in orders. Please disable it instead.',
      );
    }

    await this.prisma.voucher.delete({
      where: { id },
    });
  }
}
