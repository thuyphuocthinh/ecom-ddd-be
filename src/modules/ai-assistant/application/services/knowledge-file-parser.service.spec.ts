import { describe, it, expect, vi, beforeEach } from 'vitest';
import { KnowledgeSourceType } from '@prisma/client';
import { extractText, getDocumentProxy } from 'unpdf';
import { AiAssistantErrorCodes } from '@/core/index.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';
import { KNOWLEDGE_MAX_FILE_BYTES } from '../../domain/services/knowledge-chunker.util.js';
import { KnowledgeFileParserService } from './knowledge-file-parser.service.js';

vi.mock('unpdf', () => ({
  getDocumentProxy: vi.fn(),
  extractText: vi.fn(),
}));

describe('KnowledgeFileParserService', () => {
  let service: KnowledgeFileParserService;
  const cleanupMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    cleanupMock.mockResolvedValue(undefined);
    service = new KnowledgeFileParserService();
  });

  it('parses Markdown upload using heading chunker', async () => {
    const md = '## Quy định hoàn kho\nHoàn tồn kho ngay khi hủy đơn PENDING.';
    const result = await service.parseUpload(
      {
        buffer: Buffer.from(md, 'utf8'),
        originalname: 'sop.md',
        mimetype: 'text/markdown',
        size: Buffer.byteLength(md, 'utf8'),
      },
      'SOP Kho',
    );

    expect(result.sourceType).toBe(KnowledgeSourceType.UPLOAD_MD);
    expect(result.chunks).toEqual([
      {
        heading: 'Quy định hoàn kho',
        content: 'Hoàn tồn kho ngay khi hủy đơn PENDING.',
      },
    ]);
  });

  it('extracts PDF text via unpdf and always cleans up PDF proxy', async () => {
    vi.mocked(getDocumentProxy).mockResolvedValue({
      cleanup: cleanupMock,
    } as never);
    vi.mocked(extractText).mockResolvedValue({
      totalPages: 1,
      text: 'Chính sách bảo hành sản phẩm trong 30 ngày kể từ ngày nhận hàng.',
    } as never);

    const pdfBytes = Buffer.from('%PDF-1.7\nMock PDF payload');
    const result = await service.parseUpload(
      {
        buffer: pdfBytes,
        originalname: 'policy.pdf',
        mimetype: 'application/pdf',
        size: pdfBytes.length,
      },
      'Bảo hành',
    );

    expect(result.sourceType).toBe(KnowledgeSourceType.UPLOAD_PDF);
    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0].content).toContain('Chính sách bảo hành');
    expect(cleanupMock).toHaveBeenCalledTimes(1);
  });

  it('throws KNOWLEDGE_EMPTY_TEXT (422) when PDF has no extractable text layer', async () => {
    vi.mocked(getDocumentProxy).mockResolvedValue({
      cleanup: cleanupMock,
    } as never);
    vi.mocked(extractText).mockResolvedValue({
      totalPages: 2,
      text: '   \n\n  ',
    } as never);

    const pdfBytes = Buffer.from('%PDF-1.7\nScanned image only');
    await expect(
      service.parseUpload(
        {
          buffer: pdfBytes,
          originalname: 'scan.pdf',
          mimetype: 'application/pdf',
          size: pdfBytes.length,
        },
        'Scan',
      ),
    ).rejects.toMatchObject<Partial<AiAssistantDomainException>>({
      error: AiAssistantErrorCodes.KNOWLEDGE_EMPTY_TEXT,
    });
    expect(cleanupMock).toHaveBeenCalledTimes(1);
  });

  it('rejects oversized, invalid extension, or forged PDF header files with AI-009', async () => {
    await expect(
      service.parseUpload(undefined, 'Missing'),
    ).rejects.toMatchObject({
      error: AiAssistantErrorCodes.KNOWLEDGE_INVALID_FILE,
    });

    await expect(
      service.parseUpload(
        {
          buffer: Buffer.from('not-a-pdf-header'),
          originalname: 'fake.pdf',
          mimetype: 'application/pdf',
          size: 16,
        },
        'Fake PDF',
      ),
    ).rejects.toMatchObject({
      error: AiAssistantErrorCodes.KNOWLEDGE_INVALID_FILE,
    });

    await expect(
      service.parseUpload(
        {
          buffer: Buffer.from('binary'),
          originalname: 'virus.exe',
          mimetype: 'application/octet-stream',
          size: 6,
        },
        'Bad Ext',
      ),
    ).rejects.toMatchObject({
      error: AiAssistantErrorCodes.KNOWLEDGE_INVALID_FILE,
    });

    await expect(
      service.parseUpload(
        {
          buffer: Buffer.from('too big'),
          originalname: 'huge.txt',
          mimetype: 'text/plain',
          size: KNOWLEDGE_MAX_FILE_BYTES + 1,
        },
        'Too Large',
      ),
    ).rejects.toMatchObject({
      error: AiAssistantErrorCodes.KNOWLEDGE_INVALID_FILE,
    });
  });
});
