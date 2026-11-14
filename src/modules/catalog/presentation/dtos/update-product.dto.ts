import { IsArray, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateProductDto {
  @ApiPropertyOptional({ description: 'ID danh mục sản phẩm mới' })
  @IsOptional()
  @IsString()
  categoryId?: string;

  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional({ maxLength: 5000 })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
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
}
