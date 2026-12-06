import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CACHE } from '@/core/index.js';

const MAX_RECENTLY_VIEWED = CACHE.CATALOG.SETTINGS.RECENTLY_VIEWED_MAX_ITEMS;

export class GetRecentlyViewedQueryDto {
  @ApiPropertyOptional({
    default: 8,
    minimum: 1,
    maximum: MAX_RECENTLY_VIEWED,
    description: 'Maximum number of recently viewed products to return.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_RECENTLY_VIEWED)
  limit?: number = 8;
}

export class RecordRecentlyViewedDto {
  @ApiProperty({ description: 'Viewed product ID' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  productId!: string;
}

export class SyncRecentlyViewedDto {
  @ApiProperty({
    type: [String],
    description: `Ordered guest product IDs (newest first, max ${MAX_RECENTLY_VIEWED}).`,
  })
  @IsArray()
  @ArrayMaxSize(MAX_RECENTLY_VIEWED)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(128, { each: true })
  productIds!: string[];
}
