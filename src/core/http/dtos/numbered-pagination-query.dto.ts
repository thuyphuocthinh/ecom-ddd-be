import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import {
  NUMBERED_DEFAULT_PAGE_SIZE,
  NUMBERED_MAX_PAGE_SIZE,
} from '../../domain/types/numbered-page.js';
import type { Constructor } from './constructor.type.js';

/**
 * Adds only `page` (1, 2, 3...) to a query class. For a list that is read by cursor but can also
 * be read by page number: it goes on top of `WithCursorPagination`, which brings `limit`.
 */
export function WithPageNumber<TBase extends Constructor>(Base: TBase) {
  class PageNumber extends Base {
    @ApiPropertyOptional({
      minimum: 1,
      description: 'Page number, starting at 1 (instead of `cursor`)',
    })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    page?: number;
  }
  return PageNumber;
}

/**
 * Adds `page` (1-based) and `limit` to a query class for a list that is only read by page number
 * (no `cursor`), so the client and the OpenAPI docs see numbered pagination only.
 */
export function WithNumberedPagination<TBase extends Constructor>(Base: TBase) {
  class NumberedPagination extends Base {
    @ApiPropertyOptional({
      default: 1,
      minimum: 1,
      description: 'Page number (1-based)',
    })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    page?: number = 1;

    @ApiPropertyOptional({
      default: NUMBERED_DEFAULT_PAGE_SIZE,
      minimum: 1,
      maximum: NUMBERED_MAX_PAGE_SIZE,
      description: 'Items per page',
    })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(NUMBERED_MAX_PAGE_SIZE)
    limit?: number = NUMBERED_DEFAULT_PAGE_SIZE;
  }
  return NumberedPagination;
}

export class NumberedPaginationQueryDto extends WithNumberedPagination(
  class {},
) {}
