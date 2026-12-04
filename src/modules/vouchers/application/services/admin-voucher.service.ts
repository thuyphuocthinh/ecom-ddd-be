import { Injectable, Optional } from '@nestjs/common';
import { Prisma, VoucherType, OrderStatus } from '@prisma/client';
import {
  DomainException,
  NotificationErrorCodes,
  PrismaService,
  RedisService,
  parseDefensivePagination,
  toCappedNumberedPage,
  VoucherErrorCodes,
  type NumberedPage,
} from '@/core/index.js';
import {
  VoucherStatus,
  VoucherDomainException,
  findVoucherRuleViolation,
  voucherPublishedEvent,
  type VoucherRules,
} from '../../domain/index.js';
import type {
  AdminVoucherChanges,
  AdminVoucherFilter,
  AdminVoucherInput,
  AdminVoucherKpis,
  AdminVoucherNotifyResult,
  AdminVoucherView,
} from '../admin-voucher.types.js';

const VOUCHER_NOTIFY_COOLDOWN_SEC = 300;
const voucherNotifyCooldownKey = (voucherId: string) =>
  `voucher:notify:cooldown:${voucherId}`;

/** A voucher counts as "used" by every order that still holds it (not cancelled, not expired). */
const WITH_USED_COUNT = {
  _count: {
    select: {
      orders: {
        where: {
          status: { notIn: [OrderStatus.CANCELLED, OrderStatus.EXPIRED] },
        },
      },
    },
  },
} satisfies Prisma.VoucherInclude;

const UNIQUE_CONSTRAINT_VIOLATION = 'P2002';
const FOREIGN_KEY_VIOLATION = 'P2003';

const isPrismaError = (error: unknown, code: string): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;

type VoucherRow = {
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
};

@Injectable()
export class AdminVoucherService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redis?: RedisService,
  ) {}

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
    v: VoucherRow,
    usedCountOverride?: number,
  ): AdminVoucherView {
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
    query: AdminVoucherFilter,
  ): Promise<NumberedPage<AdminVoucherView>> {
    // 1. Parse & chặn trần Deep Offset tự động
    const { page, limit, skip } = parseDefensivePagination(query);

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
        // Tie-breaker bắt buộc: Đảm bảo thứ tự voucher tất định 100%
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: WITH_USED_COUNT,
      }),
      this.prisma.voucher.count({ where }),
    ]);

    const data = vouchers.map((v) => this.mapToDto(v));

    // 2. Đóng gói trang kết quả kèm trần Capped Count tự động
    return toCappedNumberedPage(data, { page, limit, total });
  }

  async getVoucherKpis(): Promise<AdminVoucherKpis> {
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

  async getVoucherById(id: string): Promise<AdminVoucherView> {
    const voucher = await this.prisma.voucher.findUnique({
      where: { id },
      include: WITH_USED_COUNT,
    });

    if (!voucher) {
      throw this.notFound(id);
    }

    return this.mapToDto(voucher);
  }

  async createVoucher(dto: AdminVoucherInput): Promise<AdminVoucherView> {
    const code = dto.code.toUpperCase();
    this.assertValidRules({
      type: dto.type,
      value: dto.value,
      maxDiscount: dto.maxDiscount ?? null,
      minOrderValue: dto.minOrderValue ?? 0,
      totalLimit: dto.totalLimit,
      perUserLimit: dto.perUserLimit ?? 1,
      startsAt: new Date(dto.startsAt),
      endsAt: new Date(dto.endsAt),
    });

    const existing = await this.prisma.voucher.findUnique({ where: { code } });
    if (existing) {
      throw this.codeAlreadyExists(dto.code);
    }

    try {
      const voucherData: Prisma.VoucherCreateInput = {
        id: crypto.randomUUID(),
        code,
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
      };

      const shouldNotify =
        dto.notifyCustomers === true &&
        voucherData.active &&
        new Date(dto.endsAt).getTime() > Date.now();

      const created = shouldNotify
        ? await this.prisma.$transaction(async (tx) => {
            const v = await tx.voucher.create({ data: voucherData });
            const outbox = this.buildVoucherPublishedOutbox(v);
            await tx.outboxEvent.create({
              data: {
                id: outbox.id,
                type: outbox.type,
                aggregateId: outbox.aggregateId,
                payload: outbox.payload as unknown as Prisma.InputJsonValue,
              },
            });
            return v;
          })
        : await this.prisma.voucher.create({ data: voucherData });

      if (shouldNotify && this.redis) {
        await this.redis
          .setNx(
            voucherNotifyCooldownKey(created.id),
            '1',
            VOUCHER_NOTIFY_COOLDOWN_SEC,
          )
          .catch(() => undefined);
      }

      return this.mapToDto(created, 0);
    } catch (error) {
      // Two requests with the same new code both pass the check above; the unique index stops the second
      if (isPrismaError(error, UNIQUE_CONSTRAINT_VIOLATION)) {
        throw this.codeAlreadyExists(dto.code);
      }
      throw error;
    }
  }

  async notifyVoucher(id: string): Promise<AdminVoucherNotifyResult> {
    const voucher = await this.prisma.voucher.findUnique({ where: { id } });
    if (!voucher) {
      throw this.notFound(id);
    }
    if (!voucher.active || voucher.endsAt.getTime() <= Date.now()) {
      throw new DomainException(
        NotificationErrorCodes.VOUCHER_NOT_BROADCASTABLE,
      );
    }

    const cooldownKey = voucherNotifyCooldownKey(voucher.id);
    if (this.redis) {
      const acquired = await this.redis.setNx(
        cooldownKey,
        '1',
        VOUCHER_NOTIFY_COOLDOWN_SEC,
      );
      if (!acquired) {
        throw new DomainException(
          NotificationErrorCodes.VOUCHER_NOTIFY_COOLDOWN,
        );
      }
    }

    const outbox = this.buildVoucherPublishedOutbox(voucher);
    try {
      await this.prisma.outboxEvent.create({
        data: {
          id: outbox.id,
          type: outbox.type,
          aggregateId: outbox.aggregateId,
          payload: outbox.payload as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (error) {
      if (this.redis) {
        await this.redis.del(cooldownKey).catch(() => undefined);
      }
      throw error;
    }

    return {
      voucherId: voucher.id,
      code: voucher.code,
      queued: true,
    };
  }

  private buildVoucherPublishedOutbox(voucher: {
    id: string;
    code: string;
    name: string;
    type: VoucherType;
    value: Prisma.Decimal;
    maxDiscount: Prisma.Decimal | null;
    minOrderValue: Prisma.Decimal;
    startsAt: Date;
    endsAt: Date;
  }) {
    return voucherPublishedEvent({
      voucherId: voucher.id,
      code: voucher.code,
      name: voucher.name,
      type: voucher.type,
      value: Number(voucher.value),
      maxDiscount: voucher.maxDiscount ? Number(voucher.maxDiscount) : null,
      minOrderValue: Number(voucher.minOrderValue),
      startsAt: voucher.startsAt.toISOString(),
      endsAt: voucher.endsAt.toISOString(),
    });
  }

  async updateVoucher(
    id: string,
    changes: AdminVoucherChanges,
  ): Promise<AdminVoucherView> {
    const existing = await this.prisma.voucher.findUnique({
      where: { id },
    });
    if (!existing) {
      throw this.notFound(id);
    }

    // The rules are checked on the voucher as it will be after the change, not on the change alone:
    // changing only `type` to FIXED_AMOUNT is wrong while the old cap is still there.
    this.assertValidRules({
      type: changes.type ?? existing.type,
      value: changes.value ?? Number(existing.value),
      maxDiscount:
        changes.maxDiscount !== undefined
          ? changes.maxDiscount
          : existing.maxDiscount === null
            ? null
            : Number(existing.maxDiscount),
      minOrderValue: changes.minOrderValue ?? Number(existing.minOrderValue),
      totalLimit: changes.totalLimit ?? existing.totalLimit,
      perUserLimit: changes.perUserLimit ?? existing.perUserLimit,
      startsAt: changes.startsAt
        ? new Date(changes.startsAt)
        : existing.startsAt,
      endsAt: changes.endsAt ? new Date(changes.endsAt) : existing.endsAt,
    });

    const updated = await this.prisma.voucher.update({
      where: { id },
      data: {
        name: changes.name,
        type: changes.type,
        value:
          changes.value !== undefined
            ? new Prisma.Decimal(changes.value)
            : undefined,
        maxDiscount:
          changes.maxDiscount !== undefined
            ? changes.maxDiscount !== null
              ? new Prisma.Decimal(changes.maxDiscount)
              : null
            : undefined,
        minOrderValue:
          changes.minOrderValue !== undefined
            ? new Prisma.Decimal(changes.minOrderValue)
            : undefined,
        totalLimit: changes.totalLimit,
        perUserLimit: changes.perUserLimit,
        startsAt: changes.startsAt ? new Date(changes.startsAt) : undefined,
        endsAt: changes.endsAt ? new Date(changes.endsAt) : undefined,
        active: changes.active,
      },
      include: WITH_USED_COUNT,
    });

    return this.mapToDto(updated);
  }

  async updateVoucherStatus(
    id: string,
    active: boolean,
  ): Promise<AdminVoucherView> {
    return this.updateVoucher(id, { active });
  }

  async deleteVoucher(id: string): Promise<void> {
    const existing = await this.prisma.voucher.findUnique({
      where: { id },
    });
    if (!existing) {
      throw this.notFound(id);
    }

    const orderCount = await this.prisma.order.count({
      where: { voucherId: id },
    });
    if (orderCount > 0) {
      throw this.hasOrders();
    }

    try {
      await this.prisma.voucher.delete({
        where: { id },
      });
    } catch (error) {
      // An order took the voucher between the count above and the delete; the foreign key stops it
      if (isPrismaError(error, FOREIGN_KEY_VIOLATION)) {
        throw this.hasOrders();
      }
      throw error;
    }
  }

  private assertValidRules(rules: VoucherRules): void {
    const violation = findVoucherRuleViolation(rules);
    if (violation) {
      throw new VoucherDomainException(
        VoucherErrorCodes.INVALID_RULES,
        violation,
      );
    }
  }

  private notFound(id: string): VoucherDomainException {
    return new VoucherDomainException(
      VoucherErrorCodes.NOT_FOUND,
      `Voucher ${id} not found`,
    );
  }

  private codeAlreadyExists(code: string): VoucherDomainException {
    return new VoucherDomainException(
      VoucherErrorCodes.CODE_ALREADY_EXISTS,
      `Voucher with code ${code} already exists`,
    );
  }

  private hasOrders(): VoucherDomainException {
    return new VoucherDomainException(
      VoucherErrorCodes.HAS_ORDERS,
      'Cannot delete voucher that has already been used in orders. Please disable it instead.',
    );
  }
}
