import { describe, it, expect } from 'vitest';
import { KnowledgeCategory, KnowledgeSourceType } from '@prisma/client';
import {
  chunkKnowledgeText,
  KNOWLEDGE_MAX_CHUNK_CHARS,
  rerankKnowledgeHits,
  stripVietnameseAccents,
} from './knowledge-chunker.util.js';

describe('knowledge-chunker.util', () => {
  it('strips Vietnamese accents including đ/Đ consistently', () => {
    expect(stripVietnameseAccents('Chính sách ĐỔI TRẢ ĐƠN HÀNG 7 ngày')).toBe(
      'chinh sach doi tra don hang 7 ngay',
    );
  });

  it('strips YAML frontmatter and splits Markdown by ##/### headings', () => {
    const md = `---
slug: test-doc
title: Chính sách thử
---

## Điều kiện đổi hàng
Còn nguyên tem mác trong 7 ngày.

### Quy trình xử lý
Gửi mã đơn cho CSKH.`;

    const chunks = chunkKnowledgeText(md, 'Fallback', 'MARKDOWN');
    expect(chunks).toEqual([
      {
        heading: 'Điều kiện đổi hàng',
        content: 'Còn nguyên tem mác trong 7 ngày.',
      },
      {
        heading: 'Quy trình xử lý',
        content: 'Gửi mã đơn cho CSKH.',
      },
    ]);
  });

  it('splits oversized plain text paragraphs with overlap within max chunk size', () => {
    const longParagraph = Array.from({ length: 45 }, (_, i) => `TuKhoa_${i}`)
      .join(' ')
      .repeat(4);

    const chunks = chunkKnowledgeText(
      longParagraph,
      'Tài liệu dài',
      'PLAIN_TEXT',
    );
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.heading).toBe('Tài liệu dài');
      expect(chunk.content.length).toBeLessThanOrEqual(
        KNOWLEDGE_MAX_CHUNK_CHARS + 5,
      );
    }
  });

  it('reranks RRF candidates by exact phrase, heading match, and token coverage', () => {
    const hits = rerankKnowledgeHits(
      'doi tra 7 ngay',
      [
        {
          slug: 'general',
          title: 'Chung',
          heading: 'Câu hỏi thường gặp',
          category: KnowledgeCategory.POLICY,
          sourceType: KnowledgeSourceType.SEED_MD,
          content: 'Khách hàng có thể hỏi nhân viên khi cần hỗ trợ.',
          chunkIndex: 0,
          rrfScore: 0.032,
        },
        {
          slug: 'return-policy',
          title: 'Đổi trả',
          heading: 'Điều kiện đổi trả 7 ngày',
          category: KnowledgeCategory.POLICY,
          sourceType: KnowledgeSourceType.UPLOAD_PDF,
          content: 'Hỗ trợ đổi trả 7 ngày miễn phí nếu lỗi sản xuất.',
          chunkIndex: 1,
          rrfScore: 0.028,
        },
      ],
      2,
    );

    expect(hits).toHaveLength(2);
    expect(hits[0].slug).toBe('return-policy');
    expect(hits[0].score).toBeGreaterThan(hits[1].score);
  });
});
