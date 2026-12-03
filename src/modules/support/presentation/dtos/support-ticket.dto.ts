import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  AiTranscriptRole,
  MAX_MESSAGE_ATTACHMENTS,
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
} from '../../domain/index.js';

export class AiTranscriptSnippetDto {
  @IsEnum(AiTranscriptRole)
  role!: AiTranscriptRole;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  content!: string;
}

export class CreateSupportTicketDto {
  @ApiProperty({ example: 'Cần hỗ trợ đơn hàng bị giao thiếu sản phẩm' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  subject!: string;

  @ApiProperty({ example: 'Đơn #ORD-123 của mình bị thiếu 1 áo size M.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  description!: string;

  @ApiPropertyOptional({ enum: SupportTicketCategory })
  @IsOptional()
  @IsEnum(SupportTicketCategory)
  category?: SupportTicketCategory;

  @ApiPropertyOptional({ example: 'ord_123456' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  orderId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all')
  aiSessionId?: string;

  @ApiPropertyOptional({ type: [AiTranscriptSnippetDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => AiTranscriptSnippetDto)
  transcript?: AiTranscriptSnippetDto[];

  @ApiPropertyOptional({ type: [String], maxItems: MAX_MESSAGE_ATTACHMENTS })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_MESSAGE_ATTACHMENTS)
  @IsUrl({ require_protocol: true }, { each: true })
  attachments?: string[];
}

export class ReplyCustomerTicketDto {
  @ApiProperty({
    example: 'Mình bổ sung thêm mã vận đơn và thời gian nhận hàng.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  body!: string;

  @ApiPropertyOptional({ type: [String], maxItems: MAX_MESSAGE_ATTACHMENTS })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_MESSAGE_ATTACHMENTS)
  @IsUrl({ require_protocol: true }, { each: true })
  attachments?: string[];
}

export class ReplyStaffTicketDto {
  @ApiProperty({ example: 'Chào bạn, CSKH đã kiểm tra và tạo đơn giao bù.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  body!: string;

  @ApiPropertyOptional({
    enum: SupportTicketStatus,
    default: SupportTicketStatus.WAITING_CUSTOMER,
  })
  @IsOptional()
  @IsEnum(SupportTicketStatus)
  nextStatus?: SupportTicketStatus;

  @ApiPropertyOptional({
    default: false,
    description:
      'Ghi chú nội bộ (chỉ CSKH thấy, không đổi status, không gửi email)',
  })
  @IsOptional()
  @IsBoolean()
  isInternal?: boolean;

  @ApiPropertyOptional({ type: [String], maxItems: MAX_MESSAGE_ATTACHMENTS })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_MESSAGE_ATTACHMENTS)
  @IsUrl({ require_protocol: true }, { each: true })
  attachments?: string[];

  @ApiPropertyOptional({
    description: 'Optimistic lock version từ lần đọc gần nhất',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class UpdateSupportTicketDto {
  @ApiPropertyOptional({ enum: SupportTicketStatus })
  @IsOptional()
  @IsEnum(SupportTicketStatus)
  status?: SupportTicketStatus;

  @ApiPropertyOptional({ enum: SupportTicketPriority })
  @IsOptional()
  @IsEnum(SupportTicketPriority)
  priority?: SupportTicketPriority;

  @ApiPropertyOptional({
    nullable: true,
    description: 'ID nhân viên phụ trách mới (hoặc null để trả về hàng đợi)',
  })
  @IsOptional()
  @IsString()
  assignedToId?: string | null;

  @ApiPropertyOptional({
    description: 'Optimistic lock version từ lần đọc gần nhất',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class ListCustomerTicketsQueryDto {
  @ApiPropertyOptional({ enum: SupportTicketStatus })
  @IsOptional()
  @IsEnum(SupportTicketStatus)
  status?: SupportTicketStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class ListAdminTicketsQueryDto {
  @ApiPropertyOptional({ enum: SupportTicketStatus })
  @IsOptional()
  @IsEnum(SupportTicketStatus)
  status?: SupportTicketStatus;

  @ApiPropertyOptional({ enum: SupportTicketCategory })
  @IsOptional()
  @IsEnum(SupportTicketCategory)
  category?: SupportTicketCategory;

  @ApiPropertyOptional({ enum: SupportTicketPriority })
  @IsOptional()
  @IsEnum(SupportTicketPriority)
  priority?: SupportTicketPriority;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  assignedToId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  unassignedOnly?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
