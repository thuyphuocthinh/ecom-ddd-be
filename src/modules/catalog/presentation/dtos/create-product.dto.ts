import {
  IsString,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsArray,
  ValidateNested,
  IsNumber,
  Min,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SkuDto {
  @ApiProperty({ example: 150000, description: 'Giá của SKU (VND)' })
  @IsNumber()
  @Min(0)
  price: number;

  @ApiPropertyOptional({
    example: 180000,
    description:
      'Giá trước khi giảm (hiển thị gạch ngang); phải lớn hơn price. Chỉ để hiển thị, tiền vẫn tính theo price',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  compareAtPrice?: number;

  @ApiProperty({
    example: { color: 'Red', size: 'XL' },
    description: 'Thuộc tính cấu hình của SKU',
  })
  @IsObject()
  @IsNotEmpty()
  attributes: Record<string, string>;

  @ApiProperty({
    example: 'SKU-RED-XL',
    description: 'Mã SKU duy nhất',
    maxLength: 100,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  skuCode: string;

  @ApiPropertyOptional({
    example: '8931234567890',
    description: 'Mã vạch (Barcode)',
    maxLength: 100,
  })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  barcode?: string;

  @ApiPropertyOptional({
    example: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
    description: 'URL ảnh biến thể (Cloudinary)',
    maxLength: 500,
  })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  imageUrl?: string;
}

export class CreateProductDto {
  @ApiProperty({
    example: 'cat_123',
    description: 'ID của danh mục',
    maxLength: 100,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  categoryId: string;

  @ApiProperty({
    example: 'Áo thun nam',
    description: 'Tên sản phẩm',
    maxLength: 255,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @ApiPropertyOptional({
    example: 'Áo thun cotton 100%...',
    description: 'Mô tả chi tiết sản phẩm',
    maxLength: 5000,
  })
  @IsString()
  @IsOptional()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({
    example: 'https://example.com/image.png',
    description: 'URL ảnh đại diện',
    maxLength: 500,
  })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  thumbnail?: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['https://res.cloudinary.com/.../img1.jpg'],
    description: 'Danh sách URL ảnh gallery bổ sung',
  })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  images?: string[];

  @ApiPropertyOptional({
    type: [SkuDto],
    description: 'Danh sách các phiên bản (SKU) của sản phẩm',
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SkuDto)
  @IsOptional()
  skus?: SkuDto[];
}
