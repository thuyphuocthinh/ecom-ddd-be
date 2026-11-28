import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, KnowledgeSourceType } from '@prisma/client';
import dotenv from 'dotenv';

dotenv.config();

const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://root:rootpassword@localhost:5432/ecom_db?schema=public';

const KNOWLEDGE_ROOT = path.resolve(process.cwd(), 'docs', 'knowledge');
const MAX_CHUNK_CHARS = 1000;
const OVERLAP_CHARS = 150;

const VALID_AUDIENCES = new Set(['STOREFRONT', 'ADMIN_OPS', 'ALL']);
const VALID_CATEGORIES = new Set([
  'POLICY',
  'SHIPPING',
  'PAYMENT',
  'SIZE_GUIDE',
  'OPS_SOP',
  'SYSTEM_GUIDE',
]);

function generateId(prefix) {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function parseFrontmatter(raw) {
  const normalized = raw.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) {
    throw new Error('Missing YAML frontmatter block');
  }
  const meta = {};
  for (const line of match[1].split('\n')) {
    const sep = line.indexOf(':');
    if (sep <= 0) continue;
    const key = line.slice(0, sep).trim();
    const val = line.slice(sep + 1).trim();
    if (key) meta[key] = val;
  }
  return { meta, body: match[2].trim() };
}

function splitWithOverlap(text, heading) {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= MAX_CHUNK_CHARS) {
    return [{ heading, content: clean }];
  }

  const paragraphs = clean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks = [];
  let buffer = '';

  const pushBuffer = (val) => {
    const trimmed = val.trim();
    if (trimmed) chunks.push({ heading, content: trimmed });
  };

  for (const para of paragraphs) {
    if (buffer && buffer.length + 2 + para.length <= MAX_CHUNK_CHARS) {
      buffer = `${buffer}\n\n${para}`;
      continue;
    }

    if (buffer) {
      pushBuffer(buffer);
      const overlap = buffer.slice(-OVERLAP_CHARS).trim();
      buffer = overlap ? `${overlap}\n\n${para}` : para;
    } else {
      buffer = para;
    }

    while (buffer.length > MAX_CHUNK_CHARS) {
      const sliceEnd = buffer.lastIndexOf(' ', MAX_CHUNK_CHARS);
      const cutAt = sliceEnd > MAX_CHUNK_CHARS * 0.5 ? sliceEnd : MAX_CHUNK_CHARS;
      const head = buffer.slice(0, cutAt).trim();
      pushBuffer(head);
      const tailCarry = head.slice(-OVERLAP_CHARS).trim();
      const rest = buffer.slice(cutAt).trim();
      buffer = tailCarry ? `${tailCarry} ${rest}` : rest;
    }
  }

  if (buffer) pushBuffer(buffer);
  return chunks;
}

function chunkMarkdown(body, fallbackTitle) {
  const lines = body.split('\n');
  const sections = [];
  let currentHeading = fallbackTitle;
  let currentLines = [];

  for (const line of lines) {
    const headingMatch = line.match(/^#{2,3}\s+(.+)$/);
    if (headingMatch) {
      if (currentLines.length > 0) {
        sections.push({
          heading: currentHeading,
          text: currentLines.join('\n').trim(),
        });
      }
      currentHeading = headingMatch[1].trim().slice(0, 255);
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

  const chunks = [];
  for (const section of sections) {
    chunks.push(...splitWithOverlap(section.text, section.heading));
  }
  return chunks;
}

async function collectMarkdownFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectMarkdownFiles(fullPath)));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(fullPath);
    }
  }
  return files.sort();
}

async function main() {
  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  try {
    await prisma.$connect();
    const filePaths = await collectMarkdownFiles(KNOWLEDGE_ROOT);
    const syncedSourcePaths = [];

    for (const fullPath of filePaths) {
      const relPath = path
        .relative(KNOWLEDGE_ROOT, fullPath)
        .replace(/\\/g, '/');
      const raw = await fs.readFile(fullPath, 'utf8');
      const { meta, body } = parseFrontmatter(raw);

      if (!meta.slug || !meta.title) {
        throw new Error(`Invalid frontmatter in ${relPath}: missing slug/title`);
      }
      if (!VALID_AUDIENCES.has(meta.audience)) {
        throw new Error(`Invalid audience "${meta.audience}" in ${relPath}`);
      }
      if (!VALID_CATEGORIES.has(meta.category)) {
        throw new Error(`Invalid category "${meta.category}" in ${relPath}`);
      }

      const chunks = chunkMarkdown(body, meta.title);
      if (chunks.length === 0) {
        throw new Error(`No content chunks extracted from ${relPath}`);
      }

      await prisma.$transaction(async (tx) => {
        const existing = await tx.knowledgeDocument.findUnique({
          where: { slug: meta.slug },
          select: { id: true, sourceType: true },
        });

        if (existing && existing.sourceType !== KnowledgeSourceType.SEED_MD) {
          console.warn(
            `Skip ${relPath}: slug "${meta.slug}" is managed by Admin upload (${existing.sourceType}).`,
          );
          return;
        }

        const doc = await tx.knowledgeDocument.upsert({
          where: { slug: meta.slug },
          create: {
            id: generateId('kdoc'),
            slug: meta.slug,
            title: meta.title,
            audience: meta.audience,
            category: meta.category,
            sourceType: KnowledgeSourceType.SEED_MD,
            sourcePath: relPath,
            originalFilename: path.basename(fullPath),
            mimeType: 'text/markdown',
            fileSizeBytes: Buffer.byteLength(raw, 'utf8'),
            chunkCount: chunks.length,
            isPublished: true,
          },
          update: {
            title: meta.title,
            audience: meta.audience,
            category: meta.category,
            sourceType: KnowledgeSourceType.SEED_MD,
            sourcePath: relPath,
            originalFilename: path.basename(fullPath),
            mimeType: 'text/markdown',
            fileSizeBytes: Buffer.byteLength(raw, 'utf8'),
            chunkCount: chunks.length,
          },
        });

        await tx.knowledgeChunk.deleteMany({ where: { documentId: doc.id } });
        await tx.knowledgeChunk.createMany({
          data: chunks.map((chunk, idx) => ({
            id: generateId('kchk'),
            documentId: doc.id,
            chunkIndex: idx,
            heading: chunk.heading,
            content: chunk.content,
          })),
        });
      });

      syncedSourcePaths.push(relPath);
      console.log(`Synced SEED_MD ${relPath} (${chunks.length} chunks).`);
    }

    // Only clean removed files within SEED_MD; never touch Admin uploads
    const deleted = await prisma.knowledgeDocument.deleteMany({
      where: {
        sourceType: KnowledgeSourceType.SEED_MD,
        sourcePath: { notIn: syncedSourcePaths },
      },
    });
    if (deleted.count > 0) {
      console.log(`Removed ${deleted.count} obsolete SEED_MD document(s).`);
    }
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Failed to sync knowledge docs:', err);
  process.exit(1);
});
