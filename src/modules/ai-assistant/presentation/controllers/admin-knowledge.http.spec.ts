import 'reflect-metadata';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  KnowledgeAudience,
  KnowledgeCategory,
  KnowledgeSourceType,
  UserRole,
} from '@prisma/client';
import { ClsService } from 'nestjs-cls';
import request from 'supertest';
import { AppModule } from '../../../../app.module.js';
import {
  AllExceptionsFilter,
  AuthErrorCodes,
  createValidationExceptionFactory,
  DomainException,
  JwtAuthGuard,
  LoggingInterceptor,
  Permission,
  PrismaService,
  ResponseInterceptor,
  RolePermissionCacheService,
  TimeoutInterceptor,
} from '@/core/index.js';

interface StoredDoc {
  id: string;
  slug: string;
  title: string;
  audience: KnowledgeAudience;
  category: KnowledgeCategory;
  sourceType: KnowledgeSourceType;
  sourcePath: string | null;
  originalFilename: string | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
  chunkCount: number;
  uploadedById: string | null;
  isPublished: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface StoredChunk {
  id: string;
  documentId: string;
  chunkIndex: number;
  heading: string;
  content: string;
}

/**
 * Tạo file PDF 1.4 tối giản hợp lệ (kèm bảng xref đúng byte offset)
 * để `unpdf` trích xuất thật ngay trong HTTP multipart test.
 */
function buildMinimalPdfBuffer(text?: string): Buffer {
  const escaped = (text ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
  const streamBody = text
    ? `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET`
    : 'q Q';

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'ascii')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
  ];

  const header = '%PDF-1.4\n';
  const offsets: number[] = [0];
  let cursor = Buffer.byteLength(header, 'ascii');
  for (const obj of objects) {
    offsets.push(cursor);
    cursor += Buffer.byteLength(obj, 'ascii');
  }

  const xrefOffset = cursor;
  const xrefLines = [
    `xref\n0 ${objects.length + 1}\n`,
    '0000000000 65535 f \n',
    ...offsets
      .slice(1)
      .map((off) => `${String(off).padStart(10, '0')} 00000 n \n`),
  ];
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(
    header + objects.join('') + xrefLines.join('') + trailer,
    'ascii',
  );
}

class HeaderTestAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const roleHeader = req.headers['x-test-role'] as UserRole | undefined;
    if (!roleHeader) {
      throw new DomainException(
        AuthErrorCodes.UNAUTHORIZED_ACCESS,
        'Access token missing',
      );
    }
    req.user = {
      id: (req.headers['x-test-user-id'] as string) || 'usr_test_1',
      role: roleHeader,
      ver: 1,
      sid: 'sid_test',
    };
    return true;
  }
}

describe('AdminKnowledgeController HTTP + Real unpdf + RBAC Integration', () => {
  let app: INestApplication;
  const docsStore = new Map<string, StoredDoc>();
  const chunksStore = new Map<string, StoredChunk[]>();
  let rawSqlSpy: ReturnType<typeof vi.fn>;

  beforeAll(async () => {
    process.env.MCP_SERVER_INTERNAL_API_KEY =
      process.env.MCP_SERVER_INTERNAL_API_KEY || 'test-internal-mcp-key-min-16';
    process.env.AI_DELEGATION_JWT_SECRET =
      process.env.AI_DELEGATION_JWT_SECRET ||
      'test-delegation-secret-at-least-32-chars';

    rawSqlSpy = vi.fn().mockResolvedValue([]);

    const prismaMock = {
      $connect: vi.fn().mockResolvedValue(undefined),
      $disconnect: vi.fn().mockResolvedValue(undefined),
      $queryRaw: rawSqlSpy,
      $transaction: vi.fn(async (fn) => fn(prismaMock)),
      databaseBackup: { findMany: vi.fn().mockResolvedValue([]) },
      rolePermission: { findMany: vi.fn().mockResolvedValue([]) },
      user: { findUnique: vi.fn().mockResolvedValue(null) },
      knowledgeDocument: {
        findMany: vi.fn(async ({ where }: { where?: Partial<StoredDoc> }) => {
          return Array.from(docsStore.values()).filter((d) => {
            if (where?.audience && d.audience !== where.audience) return false;
            if (
              where?.isPublished !== undefined &&
              d.isPublished !== where.isPublished
            ) {
              return false;
            }
            return true;
          });
        }),
        count: vi.fn(async ({ where }: { where?: Partial<StoredDoc> }) => {
          return Array.from(docsStore.values()).filter((d) => {
            if (where?.audience && d.audience !== where.audience) return false;
            if (
              where?.isPublished !== undefined &&
              d.isPublished !== where.isPublished
            ) {
              return false;
            }
            return true;
          }).length;
        }),
        findUnique: vi.fn(
          async ({
            where,
            select,
          }: {
            where: { id?: string; slug?: string };
            select?: { chunks?: unknown };
          }) => {
            const doc = where.id
              ? docsStore.get(where.id)
              : Array.from(docsStore.values()).find(
                  (d) => d.slug === where.slug,
                );
            if (!doc) return null;
            if (select?.chunks) {
              return {
                ...doc,
                chunks: chunksStore.get(doc.id) ?? [],
              };
            }
            return doc;
          },
        ),
        create: vi.fn(async ({ data }: { data: StoredDoc }) => {
          const created: StoredDoc = {
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          docsStore.set(created.id, created);
          return created;
        }),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Partial<StoredDoc>;
          }) => {
            const current = docsStore.get(where.id)!;
            const updated: StoredDoc = {
              ...current,
              ...data,
              updatedAt: new Date(),
            };
            docsStore.set(where.id, updated);
            return updated;
          },
        ),
        delete: vi.fn(async ({ where }: { where: { id: string } }) => {
          const existing = docsStore.get(where.id)!;
          docsStore.delete(where.id);
          chunksStore.delete(where.id);
          return existing;
        }),
      },
      knowledgeChunk: {
        createMany: vi.fn(async ({ data }: { data: StoredChunk[] }) => {
          if (data.length === 0) return { count: 0 };
          const docId = data[0].documentId;
          const prev = chunksStore.get(docId) ?? [];
          chunksStore.set(docId, [...prev, ...data]);
          return { count: data.length };
        }),
        deleteMany: vi.fn(
          async ({ where }: { where: { documentId: string } }) => {
            const count = (chunksStore.get(where.documentId) ?? []).length;
            chunksStore.set(where.documentId, []);
            return { count };
          },
        ),
      },
    };

    const rolePermCacheMock = {
      getPermissions: vi.fn(async (role: UserRole) => {
        if (role === UserRole.OPS_MANAGER) {
          return new Set([
            Permission.KNOWLEDGE_READ,
            Permission.KNOWLEDGE_WRITE,
          ]);
        }
        if (role === UserRole.ORDER_PROCESSOR) {
          return new Set([Permission.KNOWLEDGE_READ]);
        }
        return new Set<string>();
      }),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(RolePermissionCacheService)
      .useValue(rolePermCacheMock)
      .overrideGuard(JwtAuthGuard)
      .useClass(HeaderTestAuthGuard)
      .compile();

    const nestApp = moduleRef.createNestApplication<NestExpressApplication>();
    nestApp.setGlobalPrefix('api/v1');
    nestApp.useBodyParser('json', { limit: '1mb' });

    const clsService = nestApp.get(ClsService);
    const reflector = nestApp.get(Reflector);

    nestApp.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        exceptionFactory: createValidationExceptionFactory(),
      }),
    );
    nestApp.useGlobalFilters(new AllExceptionsFilter(clsService));
    nestApp.useGlobalInterceptors(
      new TimeoutInterceptor(reflector),
      new LoggingInterceptor(clsService),
      new ResponseInterceptor(),
    );

    await nestApp.init();
    app = nestApp;
  }, 30_000);

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    docsStore.clear();
    chunksStore.clear();
    rawSqlSpy.mockClear();
  });

  it('AC-2 / AC-3: parses a real PDF buffer through unpdf, supports preview, reupload, toggle publish and delete', async () => {
    const validPdf = buildMinimalPdfBuffer(
      'Chinh sach doi tra 7 ngay tai Ecom va mien phi ship don tu 500k.',
    );

    const uploadRes = await request(app.getHttpServer())
      .post('/api/v1/admin/knowledge-docs/upload')
      .set('x-test-role', UserRole.OPS_MANAGER)
      .set('x-test-user-id', 'usr_ops_9')
      .field('title', 'Chính sách đổi trả PDF')
      .field('audience', KnowledgeAudience.STOREFRONT)
      .field('category', KnowledgeCategory.POLICY)
      .field('isPublished', 'true')
      .attach('file', validPdf, {
        filename: 'doi-tra-2026.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    const created = uploadRes.body.data;
    expect(created.title).toBe('Chính sách đổi trả PDF');
    expect(created.sourceType).toBe(KnowledgeSourceType.UPLOAD_PDF);
    expect(created.chunkCount).toBe(1);
    expect(created.uploadedById).toBe('usr_ops_9');
    expect(created.chunks[0].content).toContain('Chinh sach doi tra 7 ngay');

    // Preview detail
    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/admin/knowledge-docs/${created.id}`)
      .set('x-test-role', UserRole.ORDER_PROCESSOR)
      .expect(200);
    expect(detailRes.body.data.chunks).toHaveLength(1);

    // Toggle publish false & verify filter query (?isPublished=false)
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/knowledge-docs/${created.id}`)
      .set('x-test-role', UserRole.OPS_MANAGER)
      .send({ isPublished: false })
      .expect(200);

    const unpublishedList = await request(app.getHttpServer())
      .get('/api/v1/admin/knowledge-docs?isPublished=false')
      .set('x-test-role', UserRole.ORDER_PROCESSOR)
      .expect(200);
    expect(unpublishedList.body.data).toHaveLength(1);
    expect(unpublishedList.body.meta.total).toBe(1);

    // Reupload using Markdown file
    const reuploadMd = Buffer.from(
      '## Chính sách mới\nĐổi hàng miễn phí toàn quốc trong 7 ngày.',
      'utf8',
    );
    const reuploadRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/knowledge-docs/${created.id}/reupload`)
      .set('x-test-role', UserRole.OPS_MANAGER)
      .field('title', 'Chính sách đổi trả mới')
      .attach('file', reuploadMd, {
        filename: 'doi-tra-v2.md',
        contentType: 'text/markdown',
      })
      .expect(200);
    expect(reuploadRes.body.data.sourceType).toBe(
      KnowledgeSourceType.UPLOAD_MD,
    );
    expect(reuploadRes.body.data.chunkCount).toBe(1);

    // Delete document
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/knowledge-docs/${created.id}`)
      .set('x-test-role', UserRole.OPS_MANAGER)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/admin/knowledge-docs/${created.id}`)
      .set('x-test-role', UserRole.OPS_MANAGER)
      .expect(404);
  });

  it('AC-2: rejects scanned empty PDF with 422 AI-010, forged header with 400 AI-009, and >10MB with 413', async () => {
    const emptyScanPdf = buildMinimalPdfBuffer();
    const scanRes = await request(app.getHttpServer())
      .post('/api/v1/admin/knowledge-docs/upload')
      .set('x-test-role', UserRole.ADMIN)
      .field('title', 'File scan ảnh')
      .field('audience', KnowledgeAudience.STOREFRONT)
      .field('category', KnowledgeCategory.POLICY)
      .attach('file', emptyScanPdf, {
        filename: 'scan.pdf',
        contentType: 'application/pdf',
      })
      .expect(422);
    expect(scanRes.body.code).toBe('AI-010');

    const forgedRes = await request(app.getHttpServer())
      .post('/api/v1/admin/knowledge-docs/upload')
      .set('x-test-role', UserRole.ADMIN)
      .field('title', 'Giả mạo PDF')
      .field('audience', KnowledgeAudience.STOREFRONT)
      .field('category', KnowledgeCategory.POLICY)
      .attach('file', Buffer.from('<html>not pdf</html>'), {
        filename: 'fake.pdf',
        contentType: 'application/pdf',
      })
      .expect(400);
    expect(forgedRes.body.code).toBe('AI-009');

    const tooBig = Buffer.alloc(10 * 1024 * 1024 + 1024, 'a');
    await request(app.getHttpServer())
      .post('/api/v1/admin/knowledge-docs/upload')
      .set('x-test-role', UserRole.ADMIN)
      .field('title', 'Quá dung lượng')
      .field('audience', KnowledgeAudience.STOREFRONT)
      .field('category', KnowledgeCategory.POLICY)
      .attach('file', tooBig, {
        filename: 'huge.txt',
        contentType: 'text/plain',
      })
      .expect(413);
  });

  it('AC-3: enforces JWT + RBAC read vs write separation across roles', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/admin/knowledge-docs')
      .expect(401);

    await request(app.getHttpServer())
      .get('/api/v1/admin/knowledge-docs')
      .set('x-test-role', UserRole.WAREHOUSE_STAFF)
      .expect(403);

    // Role holding knowledge:read only can list, cannot upload/delete
    await request(app.getHttpServer())
      .get('/api/v1/admin/knowledge-docs')
      .set('x-test-role', UserRole.ORDER_PROCESSOR)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/admin/knowledge-docs/upload')
      .set('x-test-role', UserRole.ORDER_PROCESSOR)
      .field('title', 'Không đủ quyền')
      .field('audience', KnowledgeAudience.STOREFRONT)
      .field('category', KnowledgeCategory.POLICY)
      .attach('file', Buffer.from('Nội dung mẫu dài trên hai mươi ký tự.'), {
        filename: 'doc.txt',
        contentType: 'text/plain',
      })
      .expect(403);
  });

  it('AC-4: exposes search_help_docs on Guest MCP endpoint and constrains SQL call to STOREFRONT/ALL', async () => {
    const internalApiKey =
      process.env.MCP_SERVER_INTERNAL_API_KEY || 'test-internal-mcp-key-min-16';

    const listRes = await request(app.getHttpServer())
      .post('/api/v1/internal/mcp/guest')
      .set('X-Internal-Api-Key', internalApiKey)
      .set('Accept', 'application/json, text/event-stream')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {},
      })
      .expect(200);

    expect(listRes.text).toContain('search_help_docs');

    await request(app.getHttpServer())
      .post('/api/v1/internal/mcp/guest')
      .set('X-Internal-Api-Key', internalApiKey)
      .set('Accept', 'application/json, text/event-stream')
      .send({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'search_help_docs',
          arguments: { query: 'doi tra 7 ngay' },
        },
      })
      .expect(200);

    expect(rawSqlSpy).toHaveBeenCalledTimes(1);
    const sqlArg = rawSqlSpy.mock.calls[0][0];
    expect(sqlArg.values).toContain('STOREFRONT');
    expect(sqlArg.values).toContain('ALL');
    expect(sqlArg.values).not.toContain('ADMIN_OPS');
  });
});
