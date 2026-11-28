import { Injectable } from '@nestjs/common';
import {
  Prisma,
  type KnowledgeCategory,
  type KnowledgeSourceType,
} from '@prisma/client';
import { PrismaService } from '@/core/index.js';
import type {
  IKnowledgeToolPort,
  McpSearchHelpDocsInput,
  McpSearchHelpDocsResult,
} from '../../application/ports/knowledge-tool.port.js';
import {
  rerankKnowledgeHits,
  stripVietnameseAccents,
} from '../../domain/services/knowledge-chunker.util.js';

const RRF_K = 60;
const BRANCH_CANDIDATE_LIMIT = 20;
const MIN_POOL_LIMIT = 16;
const POOL_MULTIPLIER = 4;

interface RawRrfCandidateRow {
  slug: string;
  title: string;
  heading: string;
  category: KnowledgeCategory;
  sourceType: KnowledgeSourceType;
  content: string;
  chunkIndex: number;
  rrfScore: number;
}

function buildOrTsQuery(rawQuery: string): string {
  const norm = stripVietnameseAccents(rawQuery);
  const tokens = Array.from(
    new Set(
      norm
        .split(/[^a-z0-9]+/)
        .filter((token) => token.length >= 2 || /^\d+$/.test(token)),
    ),
  );
  return tokens.join(' | ');
}

@Injectable()
export class KnowledgeMcpAdapter implements IKnowledgeToolPort {
  constructor(private readonly prisma: PrismaService) {}

  async searchHelpDocs(
    input: McpSearchHelpDocsInput,
  ): Promise<McpSearchHelpDocsResult> {
    const cleanQuery = input.query.trim();
    if (!cleanQuery || input.allowedAudiences.length === 0) {
      return { query: cleanQuery, hits: [] };
    }

    const safeLimit = Math.min(Math.max(input.limit, 1), 6);
    const candidatePoolLimit = Math.max(
      safeLimit * POOL_MULTIPLIER,
      MIN_POOL_LIMIT,
    );
    const orTsQuery = buildOrTsQuery(cleanQuery);
    const audienceSql = Prisma.join(
      input.allowedAudiences.map((a) => Prisma.sql`${a}::"KnowledgeAudience"`),
    );
    const categoryClause = input.category
      ? Prisma.sql`AND d."category" = ${input.category}::"KnowledgeCategory"`
      : Prisma.empty;

    const rows = await this.prisma.$queryRaw<RawRrfCandidateRow[]>(Prisma.sql`
      WITH q AS (
        SELECT
          websearch_to_tsquery('simple', public.immutable_unaccent(${cleanQuery})) AS tsq,
          CASE WHEN ${orTsQuery} <> '' THEN to_tsquery('simple', ${orTsQuery}) ELSE NULL::tsquery END AS ortq,
          lower(public.immutable_unaccent(${cleanQuery})) AS uq
      ),
      scoped AS (
        SELECT
          c."id",
          c."chunkIndex",
          c."heading",
          c."content",
          c."searchVector",
          to_tsvector('simple', public.immutable_unaccent(d."title")) AS "titleVector",
          d."slug",
          d."title",
          d."category"::text AS "category",
          d."sourceType"::text AS "sourceType"
        FROM "KnowledgeChunk" c
        JOIN "KnowledgeDocument" d ON d."id" = c."documentId"
        WHERE d."isPublished" = true
          AND d."audience" IN (${audienceSql})
          ${categoryClause}
      ),
      fts AS (
        SELECT
          "id",
          ROW_NUMBER() OVER (
            ORDER BY (
              COALESCE(ts_rank_cd("searchVector", q.tsq), 0) * 2.0
              + CASE
                  WHEN q.ortq IS NOT NULL
                    THEN COALESCE(ts_rank_cd("searchVector" || "titleVector", q.ortq), 0)
                  ELSE 0
                END
            ) DESC,
            "chunkIndex" ASC
          ) AS rank
        FROM scoped
        CROSS JOIN q
        WHERE "searchVector" @@ q.tsq
           OR (q.ortq IS NOT NULL AND ("searchVector" || "titleVector") @@ q.ortq)
        LIMIT ${BRANCH_CANDIDATE_LIMIT}
      ),
      trgm AS (
        SELECT
          "id",
          ROW_NUMBER() OVER (
            ORDER BY GREATEST(
              word_similarity(q.uq, lower(public.immutable_unaccent("heading"))),
              word_similarity(q.uq, lower(public.immutable_unaccent("content")))
            ) DESC, "chunkIndex" ASC
          ) AS rank
        FROM scoped
        CROSS JOIN q
        WHERE lower(public.immutable_unaccent("heading")) %> q.uq
           OR lower(public.immutable_unaccent("content")) %> q.uq
        LIMIT ${BRANCH_CANDIDATE_LIMIT}
      )
      SELECT
        s."slug",
        s."title",
        s."heading",
        s."category",
        s."sourceType",
        s."content",
        s."chunkIndex",
        (
          COALESCE(1.0 / (${RRF_K} + f.rank), 0)
          + COALESCE(1.0 / (${RRF_K} + t.rank), 0)
        )::float8 AS "rrfScore"
      FROM scoped s
      LEFT JOIN fts f ON f."id" = s."id"
      LEFT JOIN trgm t ON t."id" = s."id"
      WHERE f."id" IS NOT NULL OR t."id" IS NOT NULL
      ORDER BY "rrfScore" DESC, s."chunkIndex" ASC
      LIMIT ${candidatePoolLimit}
    `);

    return {
      query: cleanQuery,
      hits: rerankKnowledgeHits(cleanQuery, rows, safeLimit),
    };
  }
}
