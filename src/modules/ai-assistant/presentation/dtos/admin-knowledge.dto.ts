import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  KnowledgeAudience,
  KnowledgeCategory,
  KnowledgeSourceType,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** Tránh bẫy `Boolean("false") === true` cho query string và multipart form-data */
function parseOptionalBoolean(value: unknown): unknown {
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  if (value === '' || value === undefined) return undefined;
  return value;
}

export class ListKnowledgeDocsQueryDto {
  @ApiPropertyOptional({ description: 'Tìm theo tiêu đề hoặc tên file gốc' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: KnowledgeAudience })
  @IsOptional()
  @IsEnum(KnowledgeAudience)
  audience?: KnowledgeAudience;

  @ApiPropertyOptional({ enum: KnowledgeCategory })
  @IsOptional()
  @IsEnum(KnowledgeCategory)
  category?: KnowledgeCategory;

  @ApiPropertyOptional({ enum: KnowledgeSourceType })
  @IsOptional()
  @IsEnum(KnowledgeSourceType)
  sourceType?: KnowledgeSourceType;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => parseOptionalBoolean(value))
  @IsBoolean()
  isPublished?: boolean;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class UploadKnowledgeDocDto {
  @ApiProperty({ example: 'Chính sách đổi trả 7 ngày' })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(255)
  title!: string;

  @ApiProperty({ enum: KnowledgeAudience })
  @IsEnum(KnowledgeAudience)
  audience!: KnowledgeAudience;

  @ApiProperty({ enum: KnowledgeCategory })
  @IsEnum(KnowledgeCategory)
  category!: KnowledgeCategory;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @Transform(({ value }) => parseOptionalBoolean(value))
  @IsBoolean()
  isPublished?: boolean;
}

export class ReuploadKnowledgeDocDto {
  @ApiPropertyOptional({ description: 'Cập nhật tiêu đề mới nếu muốn' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  title?: string;
}

export class UpdateKnowledgeDocDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  title?: string;

  @ApiPropertyOptional({ enum: KnowledgeAudience })
  @IsOptional()
  @IsEnum(KnowledgeAudience)
  audience?: KnowledgeAudience;

  @ApiPropertyOptional({ enum: KnowledgeCategory })
  @IsOptional()
  @IsEnum(KnowledgeCategory)
  category?: KnowledgeCategory;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;
}
