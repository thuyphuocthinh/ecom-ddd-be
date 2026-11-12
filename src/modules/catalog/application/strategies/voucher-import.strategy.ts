import { Injectable } from '@nestjs/common';
import {
  ImportResourceType,
  OnRowErrorPolicy,
  Prisma,
  VoucherType,
} from '@prisma/client';
import { snowflake } from '@/core/index.js';
import {
  IImportStrategy,
  BatchProcessResult,
  ImportRowError,
} from './import-strategy.interface.js';

@Injectable()
export class VoucherImportStrategy implements IImportStrategy {
  readonly resourceType = ImportResourceType.VOUCHER;
  readonly requiredHeaders = [
    'code',
    'name',
    'type',
    'value',
    'totalLimit',
    'startsAt',
    'endsAt',
  ];

  validateHeaders(headers: string[]): {
    isValid: boolean;
    missingHeaders: string[];
  } {
    const headerSet = new Set(headers.map((h) => h.trim().toLowerCase()));
    const missing = this.requiredHeaders.filter(
      (req) => !headerSet.has(req.toLowerCase()),
    );
    return {
      isValid: missing.length === 0,
      missingHeaders: missing,
    };
  }

  async processBatch(
    tx: Prisma.TransactionClient,
    rows: Record<string, string>[],
    startRowIndex: number,
    onRowError: OnRowErrorPolicy,
  ): Promise<BatchProcessResult> {
    const errors: ImportRowError[] = [];
    let importedCount = 0;

    for (let i = 0; i < rows.length; i++) {
      const rowNum = startRowIndex + i;
      const raw = rows[i];
      const code = raw.code?.trim()?.toUpperCase();
      const name = raw.name?.trim();
      const typeUpper = raw.type?.trim()?.toUpperCase();
      const resolvedType: VoucherType | null =
        typeUpper === 'FIXED' || typeUpper === VoucherType.FIXED_AMOUNT
          ? VoucherType.FIXED_AMOUNT
          : typeUpper === VoucherType.PERCENTAGE
            ? VoucherType.PERCENTAGE
            : null;
      const valueNum = Number(raw.value?.trim());
      const totalLimitNum = Number(raw.totalLimit?.trim());
      const startsAtDate = new Date(raw.startsAt?.trim());
      const endsAtDate = new Date(raw.endsAt?.trim());

      if (
        !code ||
        !name ||
        !resolvedType ||
        isNaN(valueNum) ||
        valueNum <= 0 ||
        isNaN(totalLimitNum) ||
        totalLimitNum <= 0 ||
        isNaN(startsAtDate.getTime()) ||
        isNaN(endsAtDate.getTime()) ||
        startsAtDate >= endsAtDate
      ) {
        errors.push({
          row: rowNum,
          identifier: code || `ROW-${rowNum}`,
          field: 'validation',
          code: 'INVALID_DATA',
          detail:
            'Voucher requires valid code, name, type (FIXED/PERCENTAGE), value > 0, totalLimit > 0, and startsAt < endsAt',
        });
        if (onRowError === OnRowErrorPolicy.REJECT_FILE) {
          throw new Error(
            `Import aborted at row ${rowNum}: Invalid Voucher data`,
          );
        }
        continue;
      }

      try {
        await tx.voucher.upsert({
          where: { code },
          create: {
            id: snowflake.nextId(),
            code,
            name,
            type: resolvedType,
            value: new Prisma.Decimal(valueNum),
            maxDiscount: raw.maxDiscount
              ? new Prisma.Decimal(raw.maxDiscount)
              : null,
            minOrderValue: raw.minOrderValue
              ? new Prisma.Decimal(raw.minOrderValue)
              : new Prisma.Decimal(0),
            totalLimit: Math.floor(totalLimitNum),
            perUserLimit: raw.perUserLimit
              ? Math.floor(Number(raw.perUserLimit))
              : 1,
            startsAt: startsAtDate,
            endsAt: endsAtDate,
            active: raw.active
              ? raw.active.trim().toLowerCase() === 'true'
              : true,
          },
          update: {
            name,
            type: resolvedType,
            value: new Prisma.Decimal(valueNum),
            maxDiscount: raw.maxDiscount
              ? new Prisma.Decimal(raw.maxDiscount)
              : null,
            minOrderValue: raw.minOrderValue
              ? new Prisma.Decimal(raw.minOrderValue)
              : new Prisma.Decimal(0),
            totalLimit: Math.floor(totalLimitNum),
            perUserLimit: raw.perUserLimit
              ? Math.floor(Number(raw.perUserLimit))
              : 1,
            startsAt: startsAtDate,
            endsAt: endsAtDate,
            active: raw.active
              ? raw.active.trim().toLowerCase() === 'true'
              : true,
          },
        });
        importedCount++;
      } catch (err: any) {
        errors.push({
          row: rowNum,
          identifier: code,
          field: 'database',
          code: 'DB_ERROR',
          detail: err?.message || 'Database error during Voucher upsert',
        });
        if (onRowError === OnRowErrorPolicy.REJECT_FILE) throw err;
      }
    }

    return {
      processedCount: rows.length,
      importedCount,
      errorCount: errors.length,
      errors,
      affectedProductIds: [],
    };
  }
}
