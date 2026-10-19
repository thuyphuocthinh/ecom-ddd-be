import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import type {
  AdminDashboardKpis,
  ChartDataPoint,
  OrdersKpi,
  ProductsKpi,
  RevenueKpi,
  TopProduct,
  UsersKpi,
} from '../../application/admin-dashboard.types.js';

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

export class AdminTopProductsQueryDto {
  @ApiPropertyOptional({
    description: 'How many products to return',
    default: 5,
    minimum: 1,
    maximum: 50,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit: number = 5;
}

export class RevenueKpiDto implements RevenueKpi {
  @ApiProperty()
  total: number;

  @ApiProperty()
  trendPercent: number;

  @ApiProperty()
  trendUp: boolean;

  @ApiProperty()
  comparisonNote: string;
}

export class OrdersKpiDto implements OrdersKpi {
  @ApiProperty()
  total: number;

  @ApiProperty()
  pendingDispatch: number;
}

export class ProductsKpiDto implements ProductsKpi {
  @ApiProperty()
  totalProducts: number;

  @ApiProperty()
  totalSkus: number;

  @ApiProperty()
  draftCount: number;
}

export class UsersKpiDto implements UsersKpi {
  @ApiProperty()
  totalCustomers: number;

  @ApiProperty()
  suspendedCount: number;
}

export class AdminDashboardKpisResponseDto implements AdminDashboardKpis {
  @ApiProperty({ type: RevenueKpiDto })
  revenue: RevenueKpiDto;

  @ApiProperty({ type: OrdersKpiDto })
  orders: OrdersKpiDto;

  @ApiProperty({ type: ProductsKpiDto })
  products: ProductsKpiDto;

  @ApiProperty({ type: UsersKpiDto })
  users: UsersKpiDto;
}

export class ChartDataPointDto implements ChartDataPoint {
  @ApiProperty({ example: 'T2' })
  label: string;

  @ApiProperty({ description: 'Revenue in current period on this day' })
  current: number;

  @ApiProperty({ description: 'Revenue in previous period on this day' })
  previous: number;
}

export class TopProductDto implements TopProduct {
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
