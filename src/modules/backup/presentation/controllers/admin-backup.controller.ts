import {
  Controller,
  Post,
  Get,
  Delete,
  Param,
  Body,
  Query,
  Req,
  Res,
  HttpStatus,
  HttpCode,
  UseGuards,
  StreamableFile,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBearerAuth,
} from '@nestjs/swagger';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  Permission,
  CurrentUser,
  type ICurrentUser,
  ApiNumberedPageResponse,
  type NumberedPage,
  DomainException,
  BackupErrorCodes,
  SkipTimeout,
} from '@/core/index.js';
import { BackupTriggerType } from '@prisma/client';
import { TriggerBackupDto } from '../dtos/trigger-backup.dto.js';
import { BackupListQueryDto } from '../dtos/backup-list-query.dto.js';
import { DatabaseBackupResponseDto } from '../dtos/database-backup-response.dto.js';
import { BackupDownloadUrlResponseDto } from '../dtos/backup-download-url-response.dto.js';
import { DatabaseBackupMapper } from '../mappers/database-backup.mapper.js';
import {
  TriggerDatabaseBackupCommand,
  DeleteDatabaseBackupCommand,
  GetDatabaseBackupsQuery,
  GetDatabaseBackupByIdQuery,
} from '../../application/index.js';
import { DatabaseBackup } from '../../domain/entities/database-backup.entity.js';
import type { StorageDownloadResult } from '../../domain/ports/backup-storage.port.js';

@ApiTags('Admin / Database Backups')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('admin/backups')
export class AdminBackupController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @RequirePermissions(Permission.BACKUPS_CREATE)
  @ApiOperation({
    summary: 'Kích hoạt một phiên sao lưu cơ sở dữ liệu thủ công (chạy ngầm)',
  })
  @ApiResponse({
    status: HttpStatus.ACCEPTED,
    description:
      'Yêu cầu sao lưu đã được tiếp nhận và đưa vào hàng đợi xử lý ngầm',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Đã có một phiên sao lưu khác đang thực thi',
  })
  async triggerBackup(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: TriggerBackupDto,
  ) {
    return this.commandBus.execute(
      new TriggerDatabaseBackupCommand(
        BackupTriggerType.MANUAL,
        user.id,
        dto.notes,
      ),
    );
  }

  @Get()
  @RequirePermissions(Permission.BACKUPS_READ)
  @ApiOperation({
    summary: 'Lấy danh sách các bản sao lưu với phân trang và bộ lọc',
  })
  @ApiNumberedPageResponse(
    DatabaseBackupResponseDto,
    'Danh sách các bản sao lưu',
  )
  async listBackups(
    @Query() query: BackupListQueryDto,
  ): Promise<NumberedPage<DatabaseBackupResponseDto>> {
    const result: NumberedPage<DatabaseBackup> = await this.queryBus.execute(
      new GetDatabaseBackupsQuery(
        query.page,
        query.limit,
        query.status,
        query.triggerType,
      ),
    );
    return DatabaseBackupMapper.toNumberedResponseDto(result);
  }

  @Get(':id/download-url')
  @RequirePermissions(Permission.BACKUPS_READ)
  @ApiOperation({
    summary:
      'Lấy URL tải file sao lưu an toàn (Pre-signed URL R2 hoặc endpoint stream nội bộ)',
  })
  @ApiParam({ name: 'id', description: 'ID của bản sao lưu' })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Thông tin URL tải file sao lưu dạng JSON',
    type: BackupDownloadUrlResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Không tìm thấy bản sao lưu',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Bản sao lưu chưa hoàn tất',
  })
  async getDownloadUrl(
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<BackupDownloadUrlResponseDto> {
    const result: StorageDownloadResult = await this.queryBus.execute(
      new GetDatabaseBackupByIdQuery(id),
    );

    const [type, token] = req.headers.authorization?.split(' ') ?? [];
    const queryToken = (req.query as Record<string, unknown> | undefined)
      ?.token;
    const activeToken =
      type === 'Bearer' && token
        ? token
        : typeof queryToken === 'string' && queryToken.trim().length > 0
          ? queryToken.trim()
          : undefined;

    const fallbackUrl = activeToken
      ? `/api/v1/admin/backups/${id}/file?token=${encodeURIComponent(activeToken)}`
      : `/api/v1/admin/backups/${id}/file`;

    const downloadUrl = result.downloadUrl || fallbackUrl;

    return {
      downloadUrl,
      filename: result.filename,
      fileSizeBytes: result.fileSizeBytes.toString(),
      expiresInSeconds: 900,
    };
  }

  @Get(':id/file')
  @SkipTimeout()
  @RequirePermissions(Permission.BACKUPS_READ)
  @ApiOperation({
    summary: 'Stream file sao lưu nhị phân (.dump) cho lưu trữ cục bộ Local',
  })
  @ApiParam({ name: 'id', description: 'ID của bản sao lưu' })
  @ApiResponse({ status: HttpStatus.OK, description: 'Stream file binary' })
  async streamLocalFile(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const result: StorageDownloadResult = await this.queryBus.execute(
      new GetDatabaseBackupByIdQuery(id),
    );

    if (!result.stream) {
      throw new DomainException(
        BackupErrorCodes.NOT_FOUND,
        'File stream không tồn tại trên hệ thống lưu trữ cục bộ',
      );
    }

    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${result.filename}"`,
      ...(result.fileSizeBytes > 0n
        ? { 'Content-Length': result.fileSizeBytes.toString() }
        : {}),
    });

    return new StreamableFile(result.stream);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(Permission.BACKUPS_CREATE)
  @ApiOperation({ summary: 'Xóa một bản sao lưu khỏi hệ thống và kho lưu trữ' })
  @ApiParam({ name: 'id', description: 'ID của bản sao lưu cần xóa' })
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: 'Xóa thành công' })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Không tìm thấy bản sao lưu',
  })
  async deleteBackup(@Param('id') id: string): Promise<void> {
    await this.commandBus.execute(new DeleteDatabaseBackupCommand(id));
  }
}
