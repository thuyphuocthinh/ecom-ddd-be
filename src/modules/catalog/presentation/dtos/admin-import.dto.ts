import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ImportResourceType,
  ImportStatus,
  OnRowErrorPolicy,
} from '@prisma/client';
import { IsEnum, IsOptional } from 'class-validator';

export class UploadCsvImportDto {
  @ApiPropertyOptional({
    enum: OnRowErrorPolicy,
    default: OnRowErrorPolicy.SKIP_ROW,
    description:
      'Chính sách xử lý khi gặp dòng lỗi: SKIP_ROW (bỏ qua dòng lỗi) hoặc REJECT_FILE (hủy toàn bộ file)',
  })
  @IsOptional()
  @IsEnum(OnRowErrorPolicy)
  onRowError?: OnRowErrorPolicy;
}

export class CsvImportAcceptedResponseDto {
  @ApiProperty({ description: 'ID định danh phiên import (Snowflake ID)' })
  id: string;

  @ApiProperty({ enum: ImportResourceType })
  resourceType: ImportResourceType;

  @ApiProperty({ enum: ImportStatus, example: ImportStatus.QUEUED })
  status: ImportStatus;

  @ApiProperty({
    example: 'File CSV hợp lệ và đã được đưa vào hàng đợi xử lý ngầm',
  })
  message: string;

  @ApiProperty({
    example: '/api/v1/admin/imports/123456789',
    description: 'URL dùng để polling kiểm tra tiến độ xử lý',
  })
  statusUrl: string;

  @ApiProperty({
    example: 5,
    description: 'Thời gian đề xuất polling lại (giây)',
  })
  retryAfterSeconds: number;
}

export class CsvImportStatusResponseDto {
  @ApiProperty({ description: 'ID phiên import' })
  id: string;

  @ApiProperty({ description: 'Admin ID thực hiện upload' })
  adminId: string;

  @ApiProperty({ enum: ImportResourceType })
  resourceType: ImportResourceType;

  @ApiProperty({ description: 'Tên file CSV gốc' })
  filename: string;

  @ApiProperty({ enum: ImportStatus })
  status: ImportStatus;

  @ApiProperty({ enum: OnRowErrorPolicy })
  onRowError: OnRowErrorPolicy;

  @ApiProperty({ description: 'Tổng số dòng dữ liệu' })
  totalRows: number;

  @ApiProperty({ description: 'Số dòng đã quét qua' })
  processedRows: number;

  @ApiProperty({ description: 'Số dòng import thành công' })
  importedRows: number;

  @ApiProperty({ description: 'Số dòng lỗi' })
  errorRows: number;

  @ApiProperty({ description: 'Tiến độ hoàn thành (%)' })
  progressPercentage: number;

  @ApiProperty({ description: 'Checkpoint dòng cuối cùng đã commit' })
  checkpointRow: number;

  @ApiPropertyOptional({
    nullable: true,
    description: 'URL tải file CSV chi tiết các dòng lỗi (nếu có)',
    example: '/api/v1/admin/imports/123456789/errors',
  })
  errorReportUrl?: string | null;

  @ApiPropertyOptional({ nullable: true })
  errorMessage?: string | null;

  @ApiProperty()
  createdAt: Date;

  @ApiPropertyOptional({ nullable: true })
  finishedAt?: Date | null;
}
