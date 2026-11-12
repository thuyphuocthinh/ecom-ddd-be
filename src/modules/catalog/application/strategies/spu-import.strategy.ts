import { Injectable } from '@nestjs/common';
import {
  ImportResourceType,
  OnRowErrorPolicy,
  Prisma,
  ProductStatus,
} from '@prisma/client';
import { StringUtil, snowflake } from '@/core/index.js';
import {
  IImportStrategy,
  BatchProcessResult,
  ImportRowError,
} from './import-strategy.interface.js';

@Injectable()
export class SpuImportStrategy implements IImportStrategy {
  readonly resourceType = ImportResourceType.SPU;
  readonly requiredHeaders = [
    'name',
    'slug',
    'categoryId',
    'description',
    'status',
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
    const affectedProductIds: string[] = [];
    let importedCount = 0;

    for (let i = 0; i < rows.length; i++) {
      const rowNum = startRowIndex + i;
      const raw = rows[i];
      const name = raw.name?.trim();
      const slug = raw.slug?.trim() || (name ? StringUtil.slugify(name) : '');
      const categoryId = raw.categoryId?.trim();
      const statusRaw = raw.status?.trim()?.toUpperCase() || 'DRAFT';

      if (!name) {
        errors.push({
          row: rowNum,
          identifier: slug || `ROW-${rowNum}`,
          field: 'name',
          code: 'REQUIRED',
          detail: 'Product name cannot be empty',
        });
        if (onRowError === OnRowErrorPolicy.REJECT_FILE) {
          throw new Error(
            `Import aborted at row ${rowNum}: Product name required`,
          );
        }
        continue;
      }

      if (!categoryId) {
        errors.push({
          row: rowNum,
          identifier: slug,
          field: 'categoryId',
          code: 'REQUIRED',
          detail: 'categoryId is required',
        });
        if (onRowError === OnRowErrorPolicy.REJECT_FILE) {
          throw new Error(
            `Import aborted at row ${rowNum}: categoryId required`,
          );
        }
        continue;
      }

      const status = Object.values(ProductStatus).includes(
        statusRaw as ProductStatus,
      )
        ? (statusRaw as ProductStatus)
        : ProductStatus.DRAFT;

      try {
        const product = await tx.product.upsert({
          where: { slug },
          create: {
            id: snowflake.nextId(),
            name,
            slug,
            categoryId,
            description: raw.description?.trim() || null,
            thumbnail: raw.thumbnail?.trim() || null,
            status,
          },
          update: {
            name,
            categoryId,
            description: raw.description?.trim() || null,
            thumbnail: raw.thumbnail?.trim() || null,
            status,
          },
        });
        affectedProductIds.push(product.id);
        importedCount++;
      } catch (err: any) {
        errors.push({
          row: rowNum,
          identifier: slug,
          field: 'database',
          code: 'DB_ERROR',
          detail: err?.message || 'Database error occurred during upsert',
        });
        if (onRowError === OnRowErrorPolicy.REJECT_FILE) throw err;
      }
    }

    return {
      processedCount: rows.length,
      importedCount,
      errorCount: errors.length,
      errors,
      affectedProductIds: Array.from(new Set(affectedProductIds)),
    };
  }
}
