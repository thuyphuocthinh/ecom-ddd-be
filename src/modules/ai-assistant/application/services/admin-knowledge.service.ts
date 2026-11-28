import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type {
  KnowledgeAudience,
  KnowledgeCategory,
  KnowledgeSourceType,
  Prisma,
} from '@prisma/client';
import {
  AiAssistantErrorCodes,
  parseDefensivePagination,
  PrismaService,
  snowflake,
  StringUtil,
  toCappedNumberedPage,
  type NumberedPage,
} from '@/core/index.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';
import type { ParsedKnowledgeChunk } from '../../domain/services/knowledge-chunker.util.js';
import {
  KnowledgeFileParserService,
  type KnowledgeUploadFilePayload,
} from './knowledge-file-parser.service.js';

export interface ListKnowledgeDocsInput {
  search?: string;
  audience?: KnowledgeAudience;
  category?: KnowledgeCategory;
  sourceType?: KnowledgeSourceType;
  isPublished?: boolean;
  page?: number;
  limit?: number;
}

export interface UploadKnowledgeDocInput {
  title: string;
  audience: KnowledgeAudience;
  category: KnowledgeCategory;
  isPublished?: boolean;
  uploadedById?: string;
}

export interface UpdateKnowledgeDocInput {
  title?: string;
  audience?: KnowledgeAudience;
  category?: KnowledgeCategory;
  isPublished?: boolean;
}

const DOCUMENT_SUMMARY_SELECT = {
  id: true,
  slug: true,
  title: true,
  audience: true,
  category: true,
  sourceType: true,
  sourcePath: true,
  originalFilename: true,
  mimeType: true,
  fileSizeBytes: true,
  chunkCount: true,
  uploadedById: true,
  isPublished: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.KnowledgeDocumentSelect;

export type KnowledgeDocumentSummaryView = Prisma.KnowledgeDocumentGetPayload<{
  select: typeof DOCUMENT_SUMMARY_SELECT;
}>;

export type KnowledgeDocumentDetailView = Prisma.KnowledgeDocumentGetPayload<{
  select: typeof DOCUMENT_SUMMARY_SELECT & {
    chunks: {
      select: { id: true; chunkIndex: true; heading: true; content: true };
    };
  };
}>;

/**
 * Application service điều phối CRUD, phân trang và transaction lưu tri thức.
 * Toàn bộ validate định dạng & trích xuất PDF/MD được ủy quyền cho `KnowledgeFileParserService`.
 */
@Injectable()
export class AdminKnowledgeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly fileParser: KnowledgeFileParserService,
  ) {}

  async listDocuments(
    query: ListKnowledgeDocsInput,
  ): Promise<NumberedPage<KnowledgeDocumentSummaryView>> {
    const { page, limit, skip } = parseDefensivePagination(query, {
      defaultLimit: 20,
      maxLimit: 100,
    });

    const trimmedSearch = query.search?.trim();
    const where: Prisma.KnowledgeDocumentWhereInput = {
      ...(query.audience ? { audience: query.audience } : {}),
      ...(query.category ? { category: query.category } : {}),
      ...(query.sourceType ? { sourceType: query.sourceType } : {}),
      ...(query.isPublished !== undefined
        ? { isPublished: query.isPublished }
        : {}),
      ...(trimmedSearch
        ? {
            OR: [
              { title: { contains: trimmedSearch, mode: 'insensitive' } },
              {
                originalFilename: {
                  contains: trimmedSearch,
                  mode: 'insensitive',
                },
              },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.knowledgeDocument.findMany({
        where,
        select: DOCUMENT_SUMMARY_SELECT,
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.knowledgeDocument.count({ where }),
    ]);

    return toCappedNumberedPage(items, { page, limit, total });
  }

  async getDocumentDetail(id: string): Promise<KnowledgeDocumentDetailView> {
    const doc = await this.prisma.knowledgeDocument.findUnique({
      where: { id },
      select: {
        ...DOCUMENT_SUMMARY_SELECT,
        chunks: {
          select: { id: true, chunkIndex: true, heading: true, content: true },
          orderBy: { chunkIndex: 'asc' },
        },
      },
    });
    if (!doc) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.KNOWLEDGE_NOT_FOUND,
      );
    }
    return doc;
  }

  async uploadDocument(
    file: KnowledgeUploadFilePayload | undefined,
    input: UploadKnowledgeDocInput,
  ): Promise<KnowledgeDocumentDetailView> {
    const { sourceType, chunks } = await this.fileParser.parseUpload(
      file,
      input.title,
    );
    const slug = await this.buildUniqueSlug(input.title);
    const docId = `kdoc_${snowflake.nextId()}`;

    await this.prisma.$transaction(async (tx) => {
      await tx.knowledgeDocument.create({
        data: {
          id: docId,
          slug,
          title: input.title.trim(),
          audience: input.audience,
          category: input.category,
          sourceType,
          sourcePath: null,
          originalFilename: file!.originalname,
          mimeType: file!.mimetype,
          fileSizeBytes: file!.size,
          chunkCount: chunks.length,
          uploadedById: input.uploadedById ?? null,
          isPublished: input.isPublished ?? true,
        },
      });
      await this.replaceDocumentChunks(tx, docId, chunks, false);
    });

    return this.getDocumentDetail(docId);
  }

  async reuploadDocument(
    id: string,
    file: KnowledgeUploadFilePayload | undefined,
    title?: string,
  ): Promise<KnowledgeDocumentSummaryView> {
    const existing = await this.assertDocumentExists(id);
    const nextTitle = title?.trim() || existing.title;
    const { sourceType, chunks } = await this.fileParser.parseUpload(
      file,
      nextTitle,
    );

    return this.prisma.$transaction(async (tx) => {
      await this.replaceDocumentChunks(tx, id, chunks, true);
      return tx.knowledgeDocument.update({
        where: { id },
        select: DOCUMENT_SUMMARY_SELECT,
        data: {
          title: nextTitle,
          sourceType,
          sourcePath: null,
          originalFilename: file!.originalname,
          mimeType: file!.mimetype,
          fileSizeBytes: file!.size,
          chunkCount: chunks.length,
        },
      });
    });
  }

  async updateDocument(
    id: string,
    input: UpdateKnowledgeDocInput,
  ): Promise<KnowledgeDocumentSummaryView> {
    await this.assertDocumentExists(id);

    return this.prisma.knowledgeDocument.update({
      where: { id },
      select: DOCUMENT_SUMMARY_SELECT,
      data: {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.audience !== undefined ? { audience: input.audience } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.isPublished !== undefined
          ? { isPublished: input.isPublished }
          : {}),
      },
    });
  }

  async deleteDocument(id: string): Promise<{ deleted: true; id: string }> {
    await this.assertDocumentExists(id);
    await this.prisma.knowledgeDocument.delete({ where: { id } });
    return { deleted: true, id };
  }

  private async assertDocumentExists(
    id: string,
  ): Promise<{ id: string; title: string }> {
    const existing = await this.prisma.knowledgeDocument.findUnique({
      where: { id },
      select: { id: true, title: true },
    });
    if (!existing) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.KNOWLEDGE_NOT_FOUND,
      );
    }
    return existing;
  }

  private async replaceDocumentChunks(
    tx: Prisma.TransactionClient,
    documentId: string,
    chunks: readonly ParsedKnowledgeChunk[],
    clearExisting: boolean,
  ): Promise<void> {
    if (clearExisting) {
      await tx.knowledgeChunk.deleteMany({ where: { documentId } });
    }
    await tx.knowledgeChunk.createMany({
      data: chunks.map((chunk, idx) => ({
        id: `kchk_${snowflake.nextId()}`,
        documentId,
        chunkIndex: idx,
        heading: chunk.heading,
        content: chunk.content,
      })),
    });
  }

  private async buildUniqueSlug(title: string): Promise<string> {
    const base = StringUtil.slugify(title) || 'knowledge-doc';
    const trimmedBase = base.slice(0, 140);
    const existing = await this.prisma.knowledgeDocument.findUnique({
      where: { slug: trimmedBase },
      select: { id: true },
    });
    if (!existing) return trimmedBase;
    return `${trimmedBase.slice(0, 132)}-${randomBytes(3).toString('hex')}`;
  }
}
