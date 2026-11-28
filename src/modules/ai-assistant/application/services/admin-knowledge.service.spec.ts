import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  KnowledgeAudience,
  KnowledgeCategory,
  KnowledgeSourceType,
} from '@prisma/client';
import { AiAssistantErrorCodes } from '@/core/index.js';
import { AdminKnowledgeService } from './admin-knowledge.service.js';
import type { KnowledgeFileParserService } from './knowledge-file-parser.service.js';

describe('AdminKnowledgeService', () => {
  let service: AdminKnowledgeService;
  let prisma: {
    knowledgeDocument: {
      findMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    knowledgeChunk: {
      createMany: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let fileParser: { parseUpload: ReturnType<typeof vi.fn> };

  const sampleDoc = {
    id: 'kdoc_1',
    slug: 'chinh-sach-doi-tra',
    title: 'Chính sách đổi trả',
    audience: KnowledgeAudience.STOREFRONT,
    category: KnowledgeCategory.POLICY,
    sourceType: KnowledgeSourceType.UPLOAD_PDF,
    sourcePath: null,
    originalFilename: 'doi-tra.pdf',
    mimeType: 'application/pdf',
    fileSizeBytes: 1200,
    chunkCount: 2,
    uploadedById: 'usr_1',
    isPublished: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    prisma = {
      knowledgeDocument: {
        findMany: vi.fn().mockResolvedValue([sampleDoc]),
        count: vi.fn().mockResolvedValue(1),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      knowledgeChunk: {
        createMany: vi.fn().mockResolvedValue({ count: 2 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
      $transaction: vi.fn(async (fn) => fn(prisma)),
    };
    fileParser = {
      parseUpload: vi.fn().mockResolvedValue({
        sourceType: KnowledgeSourceType.UPLOAD_PDF,
        chunks: [
          { heading: 'Mục 1', content: 'Nội dung 1' },
          { heading: 'Mục 2', content: 'Nội dung 2' },
        ],
      }),
    };

    service = new AdminKnowledgeService(
      prisma as never,
      fileParser as unknown as KnowledgeFileParserService,
    );
  });

  it('lists knowledge documents with filters and pagination metadata', async () => {
    const res = await service.listDocuments({
      audience: KnowledgeAudience.STOREFRONT,
      search: 'đổi trả',
      page: 1,
      limit: 10,
    });

    expect(res.data).toHaveLength(1);
    expect(res.meta.total).toBe(1);
    expect(prisma.knowledgeDocument.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          audience: KnowledgeAudience.STOREFRONT,
          OR: expect.any(Array),
        }),
        skip: 0,
        take: 10,
      }),
    );
  });

  it('uploads document, generates unique slug fallback, and stores chunks atomically', async () => {
    prisma.knowledgeDocument.findUnique
      .mockResolvedValueOnce({ id: 'existing-slug-doc' }) // slug collision
      .mockResolvedValueOnce({ ...sampleDoc, chunks: [] }); // detail reload

    const detail = await service.uploadDocument(
      {
        buffer: Buffer.from('%PDF-1.7 test'),
        originalname: 'doi-tra.pdf',
        mimetype: 'application/pdf',
        size: 13,
      },
      {
        title: 'Chính sách đổi trả',
        audience: KnowledgeAudience.STOREFRONT,
        category: KnowledgeCategory.POLICY,
        uploadedById: 'usr_1',
      },
    );

    expect(fileParser.parseUpload).toHaveBeenCalledTimes(1);
    expect(prisma.knowledgeDocument.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          slug: expect.stringMatching(/^chinh-sach-doi-tra-[a-f0-9]{6}$/),
          sourceType: KnowledgeSourceType.UPLOAD_PDF,
          chunkCount: 2,
          uploadedById: 'usr_1',
        }),
      }),
    );
    expect(prisma.knowledgeChunk.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({ chunkIndex: 0, heading: 'Mục 1' }),
          expect.objectContaining({ chunkIndex: 1, heading: 'Mục 2' }),
        ]),
      }),
    );
    expect(detail.id).toBe('kdoc_1');
  });

  it('reuploads document replacing existing chunks in transaction', async () => {
    prisma.knowledgeDocument.findUnique.mockResolvedValueOnce({
      id: 'kdoc_1',
      title: 'Cũ',
    });
    prisma.knowledgeDocument.update.mockResolvedValueOnce({
      ...sampleDoc,
      title: 'Bản mới',
    });

    const updated = await service.reuploadDocument(
      'kdoc_1',
      {
        buffer: Buffer.from('# Mới'),
        originalname: 'moi.md',
        mimetype: 'text/markdown',
        size: 5,
      },
      'Bản mới',
    );

    expect(prisma.knowledgeChunk.deleteMany).toHaveBeenCalledWith({
      where: { documentId: 'kdoc_1' },
    });
    expect(prisma.knowledgeChunk.createMany).toHaveBeenCalledTimes(1);
    expect(updated.title).toBe('Bản mới');
  });

  it('throws KNOWLEDGE_NOT_FOUND (404) when document does not exist', async () => {
    prisma.knowledgeDocument.findUnique.mockResolvedValue(null);

    await expect(service.getDocumentDetail('missing')).rejects.toMatchObject({
      error: AiAssistantErrorCodes.KNOWLEDGE_NOT_FOUND,
    });
    await expect(
      service.updateDocument('missing', { isPublished: false }),
    ).rejects.toMatchObject({
      error: AiAssistantErrorCodes.KNOWLEDGE_NOT_FOUND,
    });
    await expect(service.deleteDocument('missing')).rejects.toMatchObject({
      error: AiAssistantErrorCodes.KNOWLEDGE_NOT_FOUND,
    });
  });

  it('updates publish toggle and deletes document cleanly', async () => {
    prisma.knowledgeDocument.findUnique.mockResolvedValue({
      id: 'kdoc_1',
      title: 'Tài liệu',
    });
    prisma.knowledgeDocument.update.mockResolvedValue({
      ...sampleDoc,
      isPublished: false,
    });

    const toggled = await service.updateDocument('kdoc_1', {
      isPublished: false,
    });
    expect(toggled.isPublished).toBe(false);

    const deleted = await service.deleteDocument('kdoc_1');
    expect(deleted).toEqual({ deleted: true, id: 'kdoc_1' });
    expect(prisma.knowledgeDocument.delete).toHaveBeenCalledWith({
      where: { id: 'kdoc_1' },
    });
  });
});
