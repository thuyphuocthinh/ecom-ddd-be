import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/core/index.js';
import {
  Voucher,
  VoucherType,
  type IVoucherRepository,
} from '../../domain/index.js';

/** The statuses in which an order no longer holds its use of a voucher. */
const CLOSED_STATUSES = ['CANCELLED', 'EXPIRED'] as const;

/** A row of the Voucher table as Prisma returns it (money comes back as Decimal). */
interface VoucherRow {
  id: string;
  code: string;
  name: string;
  type: string;
  value: { toString(): string };
  maxDiscount: { toString(): string } | null;
  minOrderValue: { toString(): string };
  totalLimit: number;
  perUserLimit: number;
  startsAt: Date;
  endsAt: Date;
  active: boolean;
}

/**
 * Reads the vouchers and counts their uses. The uses are counted from the `Order` table, read
 * only (a decision recorded in specs/decisions): this class never writes it. An order IS one use
 * while it is not CANCELLED or EXPIRED, and also while it is closed but has not given its use
 * back yet (`voucherReturnPending`), because Redis still counts it until it does.
 */
@Injectable()
export class PrismaVoucherRepository implements IVoucherRepository {
  constructor(private readonly prisma: PrismaService) {}

  async databaseNow(): Promise<Date> {
    // The database clock as UTC wall time, like every date column that holds a time
    const rows = await this.prisma.$queryRaw<
      { now: Date }[]
    >`SELECT (now() AT TIME ZONE 'UTC') AS "now"`;
    return rows[0].now;
  }

  async findByCode(code: string): Promise<Voucher | null> {
    const row = await this.prisma.voucher.findUnique({ where: { code } });
    return row ? this.toDomain(row) : null;
  }

  async listRunning(now: Date, limit: number): Promise<Voucher[]> {
    const rows = await this.prisma.voucher.findMany({
      where: { active: true, startsAt: { lte: now }, endsAt: { gt: now } },
      orderBy: [{ endsAt: 'asc' }, { id: 'asc' }],
      take: limit,
    });
    return rows.map((row) => this.toDomain(row));
  }

  countUses(voucherId: string): Promise<number> {
    return this.prisma.order.count({
      where: { voucherId, ...this.stillCounts() },
    });
  }

  countUsesByUser(voucherId: string, userId: string): Promise<number> {
    return this.prisma.order.count({
      where: { voucherId, userId, ...this.stillCounts() },
    });
  }

  async findExistingOrderIds(
    orderIds: ReadonlyArray<string>,
  ): Promise<Set<string>> {
    if (orderIds.length === 0) return new Set();
    const rows = await this.prisma.order.findMany({
      where: { id: { in: [...orderIds] } },
      select: { id: true },
    });
    return new Set(rows.map((row) => row.id));
  }

  private stillCounts() {
    return {
      OR: [
        { status: { notIn: [...CLOSED_STATUSES] } },
        { voucherReturnPending: true },
      ],
    };
  }

  private toDomain(row: VoucherRow): Voucher {
    return Voucher.restore({
      id: row.id,
      code: row.code,
      name: row.name,
      type: row.type as VoucherType,
      value: Number(row.value),
      maxDiscount: row.maxDiscount === null ? null : Number(row.maxDiscount),
      minOrderValue: Number(row.minOrderValue),
      totalLimit: row.totalLimit,
      perUserLimit: row.perUserLimit,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      active: row.active,
    });
  }
}
