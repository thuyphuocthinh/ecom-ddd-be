import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

import { NumberedPaginationQueryDto } from '@/core/index.js';
import {
  InventoryStockFilter,
  type AdminInventoryFilter,
  type AdminInventoryItem,
  type AdminInventoryStats,
  type AdminStockAdjustment,
} from '../../application/admin-inventory.types.js';

export { InventoryStockFilter };

export class AdminListInventoryQueryDto
  extends NumberedPaginationQueryDto
  implements AdminInventoryFilter
{
  @ApiPropertyOptional({
    description: 'Filter by inventory status (LOW for <=10, OUT for 0)',
    enum: InventoryStockFilter,
    example: InventoryStockFilter.LOW,
  })
  @IsOptional()
  @IsEnum(InventoryStockFilter)
  status?: InventoryStockFilter;

  @ApiPropertyOptional({
    description: 'Search by SKU code or product name',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

export class AdminAdjustStockDto implements AdminStockAdjustment {
  @ApiProperty({
    description:
      'New total physical stock on hand (must be >= currently reserved)',
    minimum: 0,
    example: 50,
  })
  @IsNotEmpty()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  totalStock: number;
}

export class AdminInventoryItemDto implements AdminInventoryItem {
  @ApiProperty({ description: 'SKU ID' })
  id: string;

  @ApiProperty({ description: 'SKU Code' })
  skuCode: string;

  @ApiProperty({ description: 'Parent product ID' })
  productId: string;

  @ApiProperty({ description: 'Parent product name' })
  productName: string;

  @ApiPropertyOptional({ description: 'Parent product thumbnail URL' })
  productThumbnail?: string | null;

  @ApiProperty({ description: 'Total stock on hand' })
  totalStock: number;

  @ApiProperty({ description: 'Stock reserved for pending orders' })
  reserved: number;

  @ApiProperty({
    description: 'Available stock to sell (totalStock - reserved)',
  })
  available: number;

  @ApiProperty({ description: 'SKU price as a number' })
  price: number;
}

export class AdminInventoryStatsDto implements AdminInventoryStats {
  @ApiProperty({ description: 'Total number of SKUs' })
  totalSkus: number;

  @ApiProperty({ description: 'Total physical items on hand across all SKUs' })
  totalStock: number;

  @ApiProperty({ description: 'Number of SKUs with stock > 0 and <= 10' })
  lowStockCount: number;

  @ApiProperty({ description: 'Number of SKUs with available stock = 0' })
  outOfStockCount: number;
}
