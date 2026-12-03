import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ADMIN_SESSION_DOMAINS,
  type AdminSessionDomain,
} from '../../domain/types/ai-chat-session.types.js';

const IMAGE_URL_OPTIONS = {
  require_protocol: true,
  protocols: ['http', 'https'],
  require_tld: false,
};

export class AiChatRequestDto {
  @ApiProperty({ description: 'Câu hỏi hoặc chỉ thị gửi tới AI Assistant' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  prompt!: string;

  @ApiPropertyOptional({ description: 'UUID phiên chat để tiếp tục hội thoại' })
  @IsOptional()
  @IsUUID('all')
  sessionId?: string;

  @ApiPropertyOptional({
    description: 'URL ảnh đã upload (khuyên dùng thay Base64)',
  })
  @IsOptional()
  @IsUrl(IMAGE_URL_OPTIONS)
  imageUrl?: string;

  @ApiPropertyOptional({ description: 'Dữ liệu ảnh Base64 (tổng body <= 1MB)' })
  @IsOptional()
  @IsString()
  imageBase64?: string;

  @ApiPropertyOptional({ type: [String], maxItems: 5 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsUrl(IMAGE_URL_OPTIONS, { each: true })
  images?: string[];

  @ApiPropertyOptional({ example: 'web' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  channelType?: string;

  @ApiPropertyOptional({ example: 'direct' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  sessionType?: string;
}

export class AiApproveRequestDto {
  @ApiProperty()
  @IsUUID('all')
  sessionId!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  messageId!: string;

  @ApiProperty({ enum: ['approve', 'reject', 'clarify'] })
  @IsIn(['approve', 'reject', 'clarify'])
  action!: 'approve' | 'reject' | 'clarify';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  selectedCandidateId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  selectedProvider?: string;

  @ApiPropertyOptional({
    description: 'Câu trả lời tự do khi giải quyết clarification',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  customAnswer?: string;
}

export class AiStreamReconnectQueryDto {
  @ApiProperty()
  @IsUUID('all')
  sessionId!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  messageId!: string;
}

export class AiHistoryQueryDto {
  @ApiProperty()
  @IsUUID('all')
  sessionId!: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class AiStopRequestDto {
  @ApiProperty({ description: 'UUID phiên chat đang chạy' })
  @IsUUID('all')
  sessionId!: string;

  @ApiProperty({ description: 'ID tin nhắn phản hồi cần dừng' })
  @IsString()
  @IsNotEmpty()
  messageId!: string;
}

export class AiListSessionsQueryDto {
  @ApiPropertyOptional({ description: 'Từ khóa tìm theo tiêu đề / preview' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class AiAdminListSessionsQueryDto extends AiListSessionsQueryDto {
  @ApiPropertyOptional({ enum: ADMIN_SESSION_DOMAINS })
  @IsOptional()
  @IsIn(ADMIN_SESSION_DOMAINS)
  domain?: AdminSessionDomain;
}

export class AiRenameSessionDto {
  @ApiProperty({ description: 'Tiêu đề mới của phiên hội thoại' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title!: string;
}

export class AiSessionIdParamDto {
  @ApiProperty({ description: 'UUID phiên hội thoại AI' })
  @IsUUID('all')
  sessionId!: string;
}
