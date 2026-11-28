import type { KnowledgeCategory, KnowledgeSourceType } from '@prisma/client';

export const KNOWLEDGE_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const KNOWLEDGE_MAX_CHUNK_CHARS = 1000;
export const KNOWLEDGE_OVERLAP_CHARS = 150;
export const KNOWLEDGE_MIN_EXTRACTED_CHARS = 20;

const RERANK_EXACT_PHRASE_BONUS = 0.025;
const RERANK_HEADING_EXACT_BONUS = 0.02;
const RERANK_HEADING_TOKEN_WEIGHT = 0.012;
const RERANK_COVERAGE_WEIGHT = 0.015;

export interface ParsedKnowledgeChunk {
  heading: string;
  content: string;
}

export interface RerankCandidate {
  slug: string;
  title: string;
  heading: string;
  category: KnowledgeCategory;
  sourceType: KnowledgeSourceType;
  content: string;
  chunkIndex: number;
  rrfScore: number;
}

export interface RerankedHit {
  slug: string;
  title: string;
  heading: string;
  category: KnowledgeCategory;
  sourceType: KnowledgeSourceType;
  content: string;
  score: number;
}

export function normalizeKnowledgeText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replaceAll('\0', '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function stripYamlFrontmatter(raw: string): string {
  const normalized = raw.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n[\s\S]*?\n---\n([\s\S]*)$/);
  return match ? match[1] : normalized;
}

/** Chuẩn hóa không dấu tiếng Việt và lowercase để rerank nhất quán */
export function stripVietnameseAccents(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Chia đoạn dài theo ranh giới đoạn văn/từ với overlap để không đứt ngữ cảnh */
export function splitTextWithOverlap(
  text: string,
  heading: string,
): ParsedKnowledgeChunk[] {
  const clean = normalizeKnowledgeText(text);
  if (!clean) return [];
  const safeHeading = heading.slice(0, 255);
  if (clean.length <= KNOWLEDGE_MAX_CHUNK_CHARS) {
    return [{ heading: safeHeading, content: clean }];
  }

  const paragraphs = clean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: ParsedKnowledgeChunk[] = [];
  let buffer = '';

  const pushBuffer = (value: string) => {
    const trimmed = value.trim();
    if (trimmed) chunks.push({ heading: safeHeading, content: trimmed });
  };

  for (const para of paragraphs) {
    if (
      buffer &&
      buffer.length + 2 + para.length <= KNOWLEDGE_MAX_CHUNK_CHARS
    ) {
      buffer = `${buffer}\n\n${para}`;
      continue;
    }

    if (buffer) {
      pushBuffer(buffer);
      const overlap = buffer.slice(-KNOWLEDGE_OVERLAP_CHARS).trim();
      buffer = overlap ? `${overlap}\n\n${para}` : para;
    } else {
      buffer = para;
    }

    while (buffer.length > KNOWLEDGE_MAX_CHUNK_CHARS) {
      const spaceIdx = buffer.lastIndexOf(' ', KNOWLEDGE_MAX_CHUNK_CHARS);
      const cutAt =
        spaceIdx > KNOWLEDGE_MAX_CHUNK_CHARS * 0.5
          ? spaceIdx
          : KNOWLEDGE_MAX_CHUNK_CHARS;
      const head = buffer.slice(0, cutAt).trim();
      pushBuffer(head);
      const carry = head.slice(-KNOWLEDGE_OVERLAP_CHARS).trim();
      const rest = buffer.slice(cutAt).trim();
      buffer = carry ? `${carry} ${rest}` : rest;
    }
  }

  if (buffer) pushBuffer(buffer);
  return chunks;
}

/** Cắt Markdown theo heading ##/###; PDF/TXT đi qua sliding window */
export function chunkKnowledgeText(
  rawText: string,
  fallbackTitle: string,
  mode: 'MARKDOWN' | 'PLAIN_TEXT',
): ParsedKnowledgeChunk[] {
  const cleaned = normalizeKnowledgeText(
    mode === 'MARKDOWN' ? stripYamlFrontmatter(rawText) : rawText,
  );
  if (!cleaned) return [];

  if (mode === 'PLAIN_TEXT') {
    return splitTextWithOverlap(cleaned, fallbackTitle);
  }

  const sections: Array<{ heading: string; text: string }> = [];
  let currentHeading = fallbackTitle;
  let currentLines: string[] = [];

  for (const line of cleaned.split('\n')) {
    const match = line.match(/^#{2,3}\s+(.+)$/);
    if (match) {
      if (currentLines.length > 0) {
        sections.push({
          heading: currentHeading,
          text: currentLines.join('\n').trim(),
        });
      }
      currentHeading = match[1].trim().slice(0, 255);
      currentLines = [];
    } else {
      currentLines.push(line);
    }
  }

  if (currentLines.length > 0) {
    sections.push({
      heading: currentHeading,
      text: currentLines.join('\n').trim(),
    });
  }

  return sections.flatMap((section) =>
    splitTextWithOverlap(section.text, section.heading),
  );
}

/**
 * Lightweight deterministic reranker trên tập ứng viên RRF từ Postgres:
 * - Thưởng điểm khi khớp nguyên cụm truy vấn trong heading/content
 * - Thưởng theo tỷ lệ token query xuất hiện trong heading và toàn chunk
 */
export function rerankKnowledgeHits(
  query: string,
  candidates: readonly RerankCandidate[],
  limit: number,
): RerankedHit[] {
  const normQuery = stripVietnameseAccents(query);
  const tokens = Array.from(
    new Set(normQuery.split(/[^a-z0-9]+/).filter((t) => t.length >= 2)),
  );

  const scored = candidates.map((candidate) => {
    const normTitle = stripVietnameseAccents(candidate.title);
    const normHeading = stripVietnameseAccents(candidate.heading);
    const normContent = stripVietnameseAccents(candidate.content);
    const normCombined = `${normTitle} ${normHeading} ${normContent}`;

    let bonus = 0;
    if (normQuery.length >= 4) {
      if (normContent.includes(normQuery)) bonus += RERANK_EXACT_PHRASE_BONUS;
      if (normHeading.includes(normQuery)) bonus += RERANK_HEADING_EXACT_BONUS;
    }
    if (tokens.length > 0) {
      const headingMatches = tokens.filter((t) =>
        normHeading.includes(t),
      ).length;
      const bodyMatches = tokens.filter((t) => normCombined.includes(t)).length;
      bonus += (headingMatches / tokens.length) * RERANK_HEADING_TOKEN_WEIGHT;
      bonus += (bodyMatches / tokens.length) * RERANK_COVERAGE_WEIGHT;
    }

    return {
      slug: candidate.slug,
      title: candidate.title,
      heading: candidate.heading,
      category: candidate.category,
      sourceType: candidate.sourceType,
      content: candidate.content,
      chunkIndex: candidate.chunkIndex,
      score: Number((candidate.rrfScore + bonus).toFixed(4)),
    };
  });

  scored.sort((a, b) => b.score - a.score || a.chunkIndex - b.chunkIndex);

  return scored.slice(0, limit).map(({ chunkIndex: _idx, ...rest }) => rest);
}
