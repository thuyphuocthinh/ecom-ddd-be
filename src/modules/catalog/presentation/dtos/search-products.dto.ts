import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
} from 'class-validator';
import { WithCursorPagination, WithPageNumber } from '@/core/index.js';
import { PRODUCT_SORTS, type ProductSort } from '../../domain/index.js';
import { PublicProductFilterDto } from './product-filter.dto.js';

export const MAX_PRODUCT_IDS_FILTER = 20;

function parseIdsQueryParam(value: unknown): string[] | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const rawList = Array.isArray(value) ? value : [value];
  const normalized = rawList
    .flatMap((entry) =>
      typeof entry === 'string' ? entry.split(',') : [String(entry)],
    )
    .map((id) => id.trim())
    .filter(Boolean);
  if (normalized.length === 0) return undefined;
  return [...new Set(normalized)];
}

/**
 * The public product list. There is no `status` on purpose: customers only ever get PUBLISHED
 * products, and the global ValidationPipe rejects a `status` query parameter as an unknown field.
 * Read it by `cursor` ("load more", newest first) or by `page` (a numbered page, any sort), not both.
 */
export class SearchProductsDto extends WithPageNumber(
  WithCursorPagination(PublicProductFilterDto),
) {
  @ApiPropertyOptional({
    type: [String],
    description:
      'Comma-separated or repeated product IDs (max 20) to fetch published items in exact requested order.',
  })
  @IsOptional()
  @Transform(({ value }) => parseIdsQueryParam(value))
  @IsArray()
  @ArrayMaxSize(MAX_PRODUCT_IDS_FILTER)
  @IsString({ each: true })
  ids?: string[];

  @ApiPropertyOptional({
    description:
      'Filter products by category ID. Includes the products of every sub-category.',
  })
  @IsOptional()
  @IsString()
  categoryId?: string;

  @ApiPropertyOptional({
    enum: PRODUCT_SORTS,
    default: 'newest',
    description:
      'newest (the default), price_asc, price_desc, or relevance (needs `search`). `cursor` only works with newest.',
  })
  @IsOptional()
  @IsIn(PRODUCT_SORTS)
  sort: ProductSort = 'newest';
}
