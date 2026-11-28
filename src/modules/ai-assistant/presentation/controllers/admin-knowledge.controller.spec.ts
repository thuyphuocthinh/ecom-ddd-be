import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { KnowledgeAudience, KnowledgeCategory, UserRole } from '@prisma/client';
import {
  Permission,
  PERMISSIONS_KEY,
  type ICurrentUser,
} from '@/core/index.js';
import type { AdminKnowledgeService } from '../../application/services/admin-knowledge.service.js';
import {
  ListKnowledgeDocsQueryDto,
  UploadKnowledgeDocDto,
} from '../dtos/admin-knowledge.dto.js';
import { AdminKnowledgeController } from './admin-knowledge.controller.js';

describe('AdminKnowledgeController & DTOs', () => {
  let controller: AdminKnowledgeController;
  let knowledgeService: {
    listDocuments: ReturnType<typeof vi.fn>;
    getDocumentDetail: ReturnType<typeof vi.fn>;
    uploadDocument: ReturnType<typeof vi.fn>;
    reuploadDocument: ReturnType<typeof vi.fn>;
    updateDocument: ReturnType<typeof vi.fn>;
    deleteDocument: ReturnType<typeof vi.fn>;
  };

  const adminUser: ICurrentUser = {
    id: 'usr_admin_1',
    role: UserRole.ADMIN,
    ver: 1,
    sid: 'sid_1',
  };

  beforeEach(() => {
    knowledgeService = {
      listDocuments: vi
        .fn()
        .mockResolvedValue({ data: [], meta: { total: 0 } }),
      getDocumentDetail: vi
        .fn()
        .mockResolvedValue({ id: 'kdoc_1', chunks: [] }),
      uploadDocument: vi
        .fn()
        .mockResolvedValue({ id: 'kdoc_new', chunkCount: 3 }),
      reuploadDocument: vi
        .fn()
        .mockResolvedValue({ id: 'kdoc_1', chunkCount: 4 }),
      updateDocument: vi
        .fn()
        .mockResolvedValue({ id: 'kdoc_1', isPublished: false }),
      deleteDocument: vi
        .fn()
        .mockResolvedValue({ deleted: true, id: 'kdoc_1' }),
    };

    controller = new AdminKnowledgeController(
      knowledgeService as unknown as AdminKnowledgeService,
    );
  });

  it('enforces KNOWLEDGE_READ on reads and KNOWLEDGE_WRITE on mutations via metadata', () => {
    const readMethods = ['listDocuments', 'getDocumentDetail'] as const;
    for (const method of readMethods) {
      expect(
        Reflect.getMetadata(
          PERMISSIONS_KEY,
          AdminKnowledgeController.prototype[method],
        ),
      ).toEqual([Permission.KNOWLEDGE_READ]);
    }

    const writeMethods = [
      'uploadDocument',
      'reuploadDocument',
      'updateDocument',
      'deleteDocument',
    ] as const;
    for (const method of writeMethods) {
      expect(
        Reflect.getMetadata(
          PERMISSIONS_KEY,
          AdminKnowledgeController.prototype[method],
        ),
      ).toEqual([Permission.KNOWLEDGE_WRITE]);
    }
  });

  it('delegates CRUD, upload (with current userId), reupload and toggle endpoints', async () => {
    const file = {
      buffer: Buffer.from('%PDF-1.7 test'),
      originalname: 'guide.pdf',
      mimetype: 'application/pdf',
      size: 13,
    };

    await controller.listDocuments({ page: 1, limit: 20 });
    expect(knowledgeService.listDocuments).toHaveBeenCalledWith({
      page: 1,
      limit: 20,
    });

    await controller.getDocumentDetail('kdoc_1');
    expect(knowledgeService.getDocumentDetail).toHaveBeenCalledWith('kdoc_1');

    await controller.uploadDocument(
      file,
      {
        title: 'Hướng dẫn',
        audience: KnowledgeAudience.STOREFRONT,
        category: KnowledgeCategory.POLICY,
        isPublished: true,
      },
      adminUser,
    );
    expect(knowledgeService.uploadDocument).toHaveBeenCalledWith(file, {
      title: 'Hướng dẫn',
      audience: KnowledgeAudience.STOREFRONT,
      category: KnowledgeCategory.POLICY,
      isPublished: true,
      uploadedById: 'usr_admin_1',
    });

    await controller.reuploadDocument('kdoc_1', file, { title: 'Bản mới' });
    expect(knowledgeService.reuploadDocument).toHaveBeenCalledWith(
      'kdoc_1',
      file,
      'Bản mới',
    );

    await controller.updateDocument('kdoc_1', { isPublished: false });
    expect(knowledgeService.updateDocument).toHaveBeenCalledWith('kdoc_1', {
      isPublished: false,
    });

    await controller.deleteDocument('kdoc_1');
    expect(knowledgeService.deleteDocument).toHaveBeenCalledWith('kdoc_1');
  });

  it('transforms string booleans accurately and rejects invalid DTO fields', async () => {
    const queryFalse = plainToInstance(ListKnowledgeDocsQueryDto, {
      isPublished: 'false',
      page: '2',
      limit: '10',
    });
    expect(queryFalse.isPublished).toBe(false);
    expect(queryFalse.page).toBe(2);
    expect(await validate(queryFalse)).toHaveLength(0);

    const uploadFalse = plainToInstance(UploadKnowledgeDocDto, {
      title: 'Tài liệu nội bộ',
      audience: KnowledgeAudience.ADMIN_OPS,
      category: KnowledgeCategory.OPS_SOP,
      isPublished: 'false',
    });
    expect(uploadFalse.isPublished).toBe(false);
    expect(await validate(uploadFalse)).toHaveLength(0);

    const invalidUpload = plainToInstance(UploadKnowledgeDocDto, {
      title: 'a',
      audience: 'INVALID_AUDIENCE',
      category: KnowledgeCategory.POLICY,
    });
    expect((await validate(invalidUpload)).length).toBeGreaterThan(0);
  });
});
