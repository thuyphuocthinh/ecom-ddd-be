import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateSkuImageDto {
  @ApiPropertyOptional({
    maxLength: 500,
    nullable: true,
    description: 'URL ảnh biến thể (Cloudinary hoặc null/empty để gỡ ảnh)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageUrl?: string | null;
}
