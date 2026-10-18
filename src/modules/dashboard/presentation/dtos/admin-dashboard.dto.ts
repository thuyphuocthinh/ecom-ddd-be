import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class AdminDashboardQueryDto {
  @ApiPropertyOptional({
    description: 'Time window in days for KPI comparison (e.g. 7, 14, 30)',
    default: 7,
    example: 7,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  rangeDays: number = 7;
}

export class RevenueKpiDto {
  @ApiProperty()
  total: number;

  @ApiProperty()
  trendPercent: number;

  @ApiProperty()
  trendUp: boolean;

  @ApiProperty()
  comparisonNote: string;
}

export class OrdersKpiDto {
  @ApiProperty()
  total: number;

  @ApiProperty()
  pendingDispatch: number;
}

export class ProductsKpiDto {
  @ApiProperty()
  totalProducts: number;

  @ApiProperty()
  totalSkus: number;

  @ApiProperty()
  draftCount: number;
}

export class UsersKpiDto {
  @ApiProperty()
  totalCustomers: number;

  @ApiProperty()
  suspendedCount: number;
}

export class AdminDashboardKpisResponseDto {
  @ApiProperty({ type: RevenueKpiDto })
  revenue: RevenueKpiDto;

  @ApiProperty({ type: OrdersKpiDto })
  orders: OrdersKpiDto;

  @ApiProperty({ type: ProductsKpiDto })
  products: ProductsKpiDto;

  @ApiProperty({ type: UsersKpiDto })
  users: UsersKpiDto;
}

export class ChartDataPointDto {
  @ApiProperty({ example: 'T2' })
  label: string;

  @ApiProperty({ description: 'Revenue in current period on this day' })
  current: number;

  @ApiProperty({ description: 'Revenue in previous period on this day' })
  previous: number;
}

export class TopProductDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  category: string;

  @ApiProperty()
  soldCount: number;

  @ApiProperty()
  revenue: number;
}
