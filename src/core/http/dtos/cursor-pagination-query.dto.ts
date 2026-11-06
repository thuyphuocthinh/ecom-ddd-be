import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  CURSOR_DEFAULT_PAGE_SIZE,
  CURSOR_MAX_PAGE_SIZE,
} from '../../domain/types/cursor-page.js';
import type { Constructor } from './constructor.type.js';

/**
 * Adds `limit` and `cursor` to a query class, so a request that has other fields too (filters)
 * gets the same two fields and the same checks as every other cursor list.
 */
export function WithCursorPagination<TBase extends Constructor>(Base: TBase) {
  class CursorPagination extends Base {
    @ApiPropertyOptional({
      default: CURSOR_DEFAULT_PAGE_SIZE,
      minimum: 1,
      maximum: CURSOR_MAX_PAGE_SIZE,
      description: 'Number of items per page',
    })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(CURSOR_MAX_PAGE_SIZE)
    limit: number = CURSOR_DEFAULT_PAGE_SIZE;

    @ApiPropertyOptional({
      description:
        'The `meta.nextCursor` of the previous page (Opaque Token or legacy ID)',
    })
    @IsOptional()
    @IsString()
    @MaxLength(512)
    cursor?: string;
  }
  return CursorPagination;
}

export class CursorPaginationQueryDto extends WithCursorPagination(class {}) {}
