import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsInt, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';

export class ProductSuggestQueryDto {
  @ApiPropertyOptional({
    description: 'Từ khóa tìm kiếm gợi ý (ví dụ: "ao po")',
    example: 'ao po',
  })
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional({
    description: 'Số lượng sản phẩm xem trước tối đa',
    example: 4,
    default: 4,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit?: number;
}

export class CategorySuggestItemDto {
  @ApiProperty({
    example: 'seed_cat_laptops',
    description: 'ID định danh danh mục',
  })
  readonly id!: string;

  @ApiProperty({
    example: 'Thời Trang Nam',
    description: 'Tên danh mục có nhiều sản phẩm khớp',
  })
  readonly name!: string;

  @ApiProperty({
    example: 42,
    description: 'Số sản phẩm trong danh mục này',
  })
  readonly count!: number;
}

export class ProductSuggestPreviewDto {
  @ApiProperty({ example: 'prod_01h8x...', description: 'ID sản phẩm' })
  readonly id!: string;

  @ApiProperty({
    example: 'Áo polo nam thể thao thoáng khí',
    description: 'Tên sản phẩm',
  })
  readonly name!: string;

  @ApiProperty({
    example: 'ao-polo-nam-the-thao',
    nullable: true,
    description: 'Slug sản phẩm',
  })
  readonly slug!: string | null;

  @ApiProperty({
    example: 'https://cdn.example.com/polo.jpg',
    nullable: true,
    description: 'Ảnh đại diện',
  })
  readonly thumbnail!: string | null;

  @ApiProperty({
    example: 189000,
    nullable: true,
    description: 'Giá bán thấp nhất của sản phẩm',
  })
  readonly minPrice!: number | null;
}

export class ProductSuggestResponseDto {
  @ApiProperty({
    example: 'ao po',
    description: 'Từ khóa người dùng đang nhập',
  })
  readonly query!: string;

  @ApiProperty({
    type: [CategorySuggestItemDto],
    description: 'Danh sách các danh mục đề xuất liên quan',
  })
  readonly categories!: CategorySuggestItemDto[];

  @ApiProperty({
    type: [ProductSuggestPreviewDto],
    description: 'Top các sản phẩm xem trước hiển thị tức thì',
  })
  readonly products!: ProductSuggestPreviewDto[];
}
