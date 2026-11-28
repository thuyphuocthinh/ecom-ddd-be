import { Injectable } from '@nestjs/common';
import { KnowledgeSourceType } from '@prisma/client';
import { extractText, getDocumentProxy } from 'unpdf';
import { AiAssistantErrorCodes } from '@/core/index.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';
import {
  chunkKnowledgeText,
  KNOWLEDGE_MAX_FILE_BYTES,
  KNOWLEDGE_MIN_EXTRACTED_CHARS,
  normalizeKnowledgeText,
  type ParsedKnowledgeChunk,
} from '../../domain/services/knowledge-chunker.util.js';

export interface KnowledgeUploadFilePayload {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

export interface ParsedKnowledgeUpload {
  sourceType: KnowledgeSourceType;
  chunks: ParsedKnowledgeChunk[];
}

const PDF_MAGIC_HEADER = '%PDF-';

/**
 * Đảm nhận toàn bộ bước tiền xử lý file upload (`.pdf`, `.md`, `.txt`):
 * kiểm tra định dạng/magic bytes, trích xuất văn bản qua `unpdf` và cắt chunk.
 */
@Injectable()
export class KnowledgeFileParserService {
  async parseUpload(
    file: KnowledgeUploadFilePayload | undefined,
    fallbackTitle: string,
  ): Promise<ParsedKnowledgeUpload> {
    const sourceType = this.validateAndDetectSourceType(file);
    const rawText =
      sourceType === KnowledgeSourceType.UPLOAD_PDF
        ? await this.extractPdfText(file!.buffer)
        : file!.buffer.toString('utf8');

    const normalized = normalizeKnowledgeText(rawText);
    if (normalized.length < KNOWLEDGE_MIN_EXTRACTED_CHARS) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.KNOWLEDGE_EMPTY_TEXT,
      );
    }

    const mode =
      sourceType === KnowledgeSourceType.UPLOAD_MD ? 'MARKDOWN' : 'PLAIN_TEXT';
    const chunks = chunkKnowledgeText(normalized, fallbackTitle.trim(), mode);
    if (chunks.length === 0) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.KNOWLEDGE_EMPTY_TEXT,
      );
    }

    return { sourceType, chunks };
  }

  private validateAndDetectSourceType(
    file: KnowledgeUploadFilePayload | undefined,
  ): KnowledgeSourceType {
    if (
      !file ||
      !file.buffer ||
      file.size <= 0 ||
      file.size > KNOWLEDGE_MAX_FILE_BYTES
    ) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.KNOWLEDGE_INVALID_FILE,
      );
    }

    const lowerName = file.originalname.toLowerCase();
    if (lowerName.endsWith('.pdf')) {
      const header = file.buffer.subarray(0, 5).toString('ascii');
      if (header !== PDF_MAGIC_HEADER) {
        throw new AiAssistantDomainException(
          AiAssistantErrorCodes.KNOWLEDGE_INVALID_FILE,
        );
      }
      return KnowledgeSourceType.UPLOAD_PDF;
    }
    if (lowerName.endsWith('.md') || lowerName.endsWith('.markdown')) {
      return KnowledgeSourceType.UPLOAD_MD;
    }
    if (lowerName.endsWith('.txt')) {
      return KnowledgeSourceType.UPLOAD_TEXT;
    }

    throw new AiAssistantDomainException(
      AiAssistantErrorCodes.KNOWLEDGE_INVALID_FILE,
    );
  }

  private async extractPdfText(buffer: Buffer): Promise<string> {
    let proxy: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
    try {
      proxy = await getDocumentProxy(new Uint8Array(buffer));
      const result = await extractText(proxy, { mergePages: true });
      return result.text;
    } catch {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.KNOWLEDGE_INVALID_FILE,
      );
    } finally {
      if (proxy) {
        await proxy.cleanup(false).catch(() => undefined);
      }
    }
  }
}
