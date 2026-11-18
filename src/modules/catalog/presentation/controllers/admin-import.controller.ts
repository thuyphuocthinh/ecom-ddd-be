import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  UploadedFile,
  UseInterceptors,
  UseGuards,
  HttpStatus,
  HttpCode,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiConsumes,
  ApiBody,
  ApiResponse,
  ApiParam,
} from '@nestjs/swagger';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  Permission,
  CurrentUser,
  type ICurrentUser,
  SetTimeout,
} from '@/core/index.js';
import { ImportResourceType } from '@prisma/client';
import {
  UploadCsvImportDto,
  CsvImportAcceptedResponseDto,
  CsvImportStatusResponseDto,
} from '../dtos/admin-import.dto.js';
import { StartCsvImportCommand } from '../../application/commands/start-csv-import.command.js';
import { GetCsvImportStatusQuery } from '../../application/queries/get-csv-import-status.query.js';
import { GetCsvImportErrorsQuery } from '../../application/queries/get-csv-import-errors.query.js';
import type { CsvImportErrorsResult } from '../../application/queries/get-csv-import-errors.handler.js';

interface UploadedFilePayload {
  buffer: Buffer;
  originalname: string;
}

@ApiTags('Admin - Bulk Imports')
@ApiBearerAuth()
@Controller('admin/imports')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(Permission.CATALOG_IMPORT)
export class AdminImportController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Post(':resourceType')
  @SetTimeout(60_000)
  @HttpCode(HttpStatus.ACCEPTED)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 50 * 1024 * 1024, // 50MB
        files: 1,
      },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Upload file CSV hàng loạt cho SPU, SKU hoặc VOUCHER (Admin Only)',
    description:
      'Fast header validation trong < 100ms. Trả về ngay HTTP 202 Accepted kèm URL polling tiến độ.',
  })
  @ApiParam({ name: 'resourceType', enum: ImportResourceType })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        onRowError: {
          type: 'string',
          enum: ['SKIP_ROW', 'REJECT_FILE'],
          default: 'SKIP_ROW',
        },
      },
    },
  })
  @ApiResponse({
    status: 202,
    description: 'File hợp lệ, đã đưa vào hàng đợi xử lý',
    type: CsvImportAcceptedResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'File rỗng hoặc ResourceType không hợp lệ',
  })
  @ApiResponse({
    status: 422,
    description: 'Thiếu headers bắt buộc trong file CSV',
  })
  async uploadImport(
    @Param('resourceType') resourceType: string,
    @UploadedFile() file: UploadedFilePayload | undefined,
    @Body() dto: UploadCsvImportDto,
    @CurrentUser() admin: ICurrentUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CsvImportAcceptedResponseDto> {
    const result = await this.commandBus.execute<
      StartCsvImportCommand,
      CsvImportAcceptedResponseDto
    >(
      new StartCsvImportCommand(
        admin.id,
        resourceType,
        file?.originalname,
        file?.buffer,
        dto.onRowError,
      ),
    );

    res.setHeader('Location', result.statusUrl);
    res.setHeader('Retry-After', String(result.retryAfterSeconds));
    return result;
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Kiểm tra tiến độ import CSV theo thời gian thực (Admin Only)',
  })
  @ApiResponse({ status: 200, type: CsvImportStatusResponseDto })
  @ApiResponse({ status: 404, description: 'Không tìm thấy phiên import' })
  async getStatus(
    @Param('id') id: string,
  ): Promise<CsvImportStatusResponseDto> {
    return this.queryBus.execute<
      GetCsvImportStatusQuery,
      CsvImportStatusResponseDto
    >(new GetCsvImportStatusQuery(id));
  }

  @Get(':id/errors')
  @SetTimeout(60_000)
  @ApiOperation({
    summary: 'Tải file CSV báo cáo chi tiết các dòng bị lỗi (Admin Only)',
  })
  @ApiResponse({ status: 200, description: 'File errors.csv dạng stream' })
  @ApiResponse({ status: 404, description: 'Không tìm thấy file lỗi' })
  async downloadErrors(
    @Param('id') id: string,
    @Res() res: Response,
  ): Promise<void> {
    const { stream, filename } = await this.queryBus.execute<
      GetCsvImportErrorsQuery,
      CsvImportErrorsResult
    >(new GetCsvImportErrorsQuery(id));

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    stream.pipe(res);
  }
}
