import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  KnowledgeAudience,
  KnowledgeCategory,
  KnowledgeSourceType,
} from '@prisma/client';
import { KnowledgeMcpAdapter } from './knowledge-mcp.adapter.js';

describe('KnowledgeMcpAdapter', () => {
  let prisma: { $queryRaw: ReturnType<typeof vi.fn> };
  let adapter: KnowledgeMcpAdapter;

  beforeEach(() => {
    prisma = { $queryRaw: vi.fn().mockResolvedValue([]) };
    adapter = new KnowledgeMcpAdapter(prisma as never);
  });

  it('returns empty hits without querying DB when query is blank or audiences empty', async () => {
    const emptyQuery = await adapter.searchHelpDocs({
      query: '   ',
      allowedAudiences: [KnowledgeAudience.STOREFRONT, KnowledgeAudience.ALL],
      limit: 4,
    });
    expect(emptyQuery).toEqual({ query: '', hits: [] });

    const noAudience = await adapter.searchHelpDocs({
      query: 'đổi trả',
      allowedAudiences: [],
      limit: 4,
    });
    expect(noAudience).toEqual({ query: 'đổi trả', hits: [] });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('passes audience scope, category filter, immutable_unaccent SQL and reranks candidates', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        slug: 'shipping',
        title: 'Vận chuyển GHN',
        heading: 'Thời gian giao hàng',
        category: KnowledgeCategory.SHIPPING,
        sourceType: KnowledgeSourceType.SEED_MD,
        content: 'Giao nội thành trong 1-2 ngày.',
        chunkIndex: 0,
        rrfScore: 0.032,
      },
      {
        slug: 'return-policy',
        title: 'Đổi trả 7 ngày',
        heading: 'Chính sách đổi trả 7 ngày',
        category: KnowledgeCategory.POLICY,
        sourceType: KnowledgeSourceType.UPLOAD_PDF,
        content: 'Hỗ trợ đổi trả 7 ngày miễn phí nếu lỗi sản xuất.',
        chunkIndex: 1,
        rrfScore: 0.03,
      },
    ]);

    const result = await adapter.searchHelpDocs({
      query: 'doi tra 7 ngay',
      allowedAudiences: [KnowledgeAudience.STOREFRONT, KnowledgeAudience.ALL],
      category: KnowledgeCategory.POLICY,
      limit: 10, // should clamp cleanly to <= 6
    });

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    const sqlArg = prisma.$queryRaw.mock.calls[0][0];
    const joinedSql = sqlArg.strings.join(' ');
    expect(joinedSql).toContain('immutable_unaccent');
    expect(joinedSql).toContain('titleVector');
    // pg_trgm is case-insensitive; avoid wrapping column expression in lower() so Postgres can use the GIN expression index
    expect(joinedSql).not.toContain(
      'lower(public.immutable_unaccent("heading"))',
    );
    expect(joinedSql).not.toContain(
      'lower(public.immutable_unaccent("content"))',
    );
    expect(sqlArg.values).toContain('doi | tra | 7 | ngay');
    expect(sqlArg.values).toContain('STOREFRONT');
    expect(sqlArg.values).toContain('ALL');
    expect(sqlArg.values).not.toContain('ADMIN_OPS');

    expect(result.query).toBe('doi tra 7 ngay');
    expect(result.hits[0].slug).toBe('return-policy');
    expect(result.hits[0].score).toBeGreaterThan(result.hits[1].score);
  });
});
