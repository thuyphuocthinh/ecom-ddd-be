import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentUser,
  JwtAuthGuard,
  Permission,
  PermissionsGuard,
  RequirePermissions,
  SetTimeout,
  type ICurrentUser,
} from '@/core/index.js';
import { AdminKnowledgeService } from '../../application/services/admin-knowledge.service.js';
import type { KnowledgeUploadFilePayload } from '../../application/services/knowledge-file-parser.service.js';
import { KNOWLEDGE_MAX_FILE_BYTES } from '../../domain/services/knowledge-chunker.util.js';
import {
  ListKnowledgeDocsQueryDto,
  ReuploadKnowledgeDocDto,
  UpdateKnowledgeDocDto,
  UploadKnowledgeDocDto,
} from '../dtos/admin-knowledge.dto.js';

const KNOWLEDGE_UPLOAD_INTERCEPTOR = FileInterceptor('file', {
  limits: {
    fileSize: KNOWLEDGE_MAX_FILE_BYTES,
    files: 1,
  },
});

@ApiTags('Admin - Knowledge Base')
@ApiBearerAuth()
@Controller('admin/knowledge-docs')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminKnowledgeController {
  constructor(private readonly knowledgeService: AdminKnowledgeService) {}

  @Get()
  @RequirePermissions(Permission.KNOWLEDGE_READ)
  @ApiOperation({ summary: 'Danh sách tài liệu tri thức RAG (Admin)' })
  listDocuments(@Query() query: ListKnowledgeDocsQueryDto) {
    return this.knowledgeService.listDocuments(query);
  }

  @Get(':id')
  @RequirePermissions(Permission.KNOWLEDGE_READ)
  @ApiOperation({
    summary: 'Chi tiết tài liệu kèm danh sách chunks đã trích xuất',
  })
  getDocumentDetail(@Param('id') id: string) {
    return this.knowledgeService.getDocumentDetail(id);
  }

  @Post('upload')
  @RequirePermissions(Permission.KNOWLEDGE_WRITE)
  @SetTimeout(30_000)
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(KNOWLEDGE_UPLOAD_INTERCEPTOR)
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Upload file .pdf / .md / .txt để tách chunk và nạp tri thức RAG',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'title', 'audience', 'category'],
      properties: {
        file: { type: 'string', format: 'binary' },
        title: { type: 'string' },
        audience: { type: 'string', enum: ['STOREFRONT', 'ADMIN_OPS', 'ALL'] },
        category: {
          type: 'string',
          enum: [
            'POLICY',
            'SHIPPING',
            'PAYMENT',
            'SIZE_GUIDE',
            'OPS_SOP',
            'SYSTEM_GUIDE',
          ],
        },
        isPublished: { type: 'boolean', default: true },
      },
    },
  })
  uploadDocument(
    @UploadedFile() file: KnowledgeUploadFilePayload | undefined,
    @Body() dto: UploadKnowledgeDocDto,
    @CurrentUser() user: ICurrentUser,
  ) {
    return this.knowledgeService.uploadDocument(file, {
      ...dto,
      uploadedById: user.id,
    });
  }

  @Post(':id/reupload')
  @RequirePermissions(Permission.KNOWLEDGE_WRITE)
  @SetTimeout(30_000)
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(KNOWLEDGE_UPLOAD_INTERCEPTOR)
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Upload file mới thay thế toàn bộ chunks của tài liệu cũ',
  })
  reuploadDocument(
    @Param('id') id: string,
    @UploadedFile() file: KnowledgeUploadFilePayload | undefined,
    @Body() dto: ReuploadKnowledgeDocDto,
  ) {
    return this.knowledgeService.reuploadDocument(id, file, dto.title);
  }

  @Patch(':id')
  @RequirePermissions(Permission.KNOWLEDGE_WRITE)
  @ApiOperation({
    summary: 'Cập nhật tiêu đề, phạm vi, danh mục hoặc trạng thái xuất bản',
  })
  updateDocument(@Param('id') id: string, @Body() dto: UpdateKnowledgeDocDto) {
    return this.knowledgeService.updateDocument(id, dto);
  }

  @Delete(':id')
  @RequirePermissions(Permission.KNOWLEDGE_WRITE)
  @ApiOperation({ summary: 'Xóa tài liệu tri thức và toàn bộ chunks' })
  deleteDocument(@Param('id') id: string) {
    return this.knowledgeService.deleteDocument(id);
  }
}
