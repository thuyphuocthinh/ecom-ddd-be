import { Injectable } from '@nestjs/common';
import { ImportResourceType, OnRowErrorPolicy, Prisma } from '@prisma/client';
import { snowflake } from '@/core/index.js';
import {
  IImportStrategy,
  BatchProcessResult,
  ImportRowError,
} from './import-strategy.interface.js';

@Injectable()
export class SkuImportStrategy implements IImportStrategy {
  readonly resourceType = ImportResourceType.SKU;
  readonly requiredHeaders = ['skuCode', 'productId', 'price', 'onHand'];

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
    const affectedProductIds = new Set<string>();

    for (let i = 0; i < rows.length; i++) {
      const rowNum = startRowIndex + i;
      const raw = rows[i];
      const skuCode = raw.skuCode?.trim();
      const productId = raw.productId?.trim();
      const priceNum = Number(raw.price?.trim());
      const onHandNum = Number(raw.onHand?.trim());

      if (
        !skuCode ||
        !productId ||
        isNaN(priceNum) ||
        priceNum < 0 ||
        isNaN(onHandNum) ||
        onHandNum < 0
      ) {
        errors.push({
          row: rowNum,
          identifier: skuCode || `ROW-${rowNum}`,
          field: 'validation',
          code: 'INVALID_DATA',
          detail:
            'skuCode, productId, valid price >= 0 and onHand >= 0 are required',
        });
        if (onRowError === OnRowErrorPolicy.REJECT_FILE) {
          throw new Error(`Import aborted at row ${rowNum}: Invalid SKU data`);
        }
        continue;
      }

      let parsedAttributes: Prisma.InputJsonValue = {};
      if (raw.attributes) {
        try {
          parsedAttributes = JSON.parse(raw.attributes);
        } catch {
          parsedAttributes = { raw: raw.attributes };
        }
      }

      try {
        const skuId = snowflake.nextId();
        const sku = await tx.sku.upsert({
          where: { skuCode },
          create: {
            id: skuId,
            productId,
            skuCode,
            price: new Prisma.Decimal(priceNum),
            compareAtPrice: raw.compareAtPrice
              ? new Prisma.Decimal(raw.compareAtPrice)
              : null,
            barcode: raw.barcode?.trim() || null,
            attributes: parsedAttributes,
          },
          update: {
            productId,
            price: new Prisma.Decimal(priceNum),
            compareAtPrice: raw.compareAtPrice
              ? new Prisma.Decimal(raw.compareAtPrice)
              : null,
            barcode: raw.barcode?.trim() || null,
            attributes: parsedAttributes,
          },
        });

        // Khởi tạo hoặc cập nhật tồn kho SkuStock
        await tx.skuStock.upsert({
          where: { skuId: sku.id },
          create: {
            skuId: sku.id,
            onHand: Math.floor(onHandNum),
          },
          update: {
            onHand: Math.floor(onHandNum),
          },
        });

        importedCount++;
        affectedProductIds.add(productId);
      } catch (err: any) {
        errors.push({
          row: rowNum,
          identifier: skuCode,
          field: 'database',
          code: 'DB_ERROR',
          detail: err?.message || 'Database error occurred during SKU upsert',
        });
        if (onRowError === OnRowErrorPolicy.REJECT_FILE) throw err;
      }
    }

    // Đồng bộ lại minPrice cho các Product cha bị ảnh hưởng ngay trong cùng transaction
    if (affectedProductIds.size > 0) {
      for (const prodId of affectedProductIds) {
        const agg = await tx.sku.aggregate({
          where: { productId: prodId },
          _min: { price: true },
        });
        if (agg._min.price !== null) {
          await tx.product.update({
            where: { id: prodId },
            data: { minPrice: agg._min.price },
          });
        }
      }
    }

    return {
      processedCount: rows.length,
      importedCount,
      errorCount: errors.length,
      errors,
      affectedProductIds: Array.from(affectedProductIds),
    };
  }
}
