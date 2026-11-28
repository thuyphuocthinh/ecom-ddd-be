import 'reflect-metadata';
import {
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { Test } from '@nestjs/testing';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ClsService } from 'nestjs-cls';
import request from 'supertest';
import { AppModule } from '../../app.module.js';
import {
  AllExceptionsFilter,
  createValidationExceptionFactory,
  LoggingInterceptor,
  PrismaService,
  ResponseInterceptor,
  TimeoutInterceptor,
} from '@/core/index.js';
import { DelegationTokenService } from './application/services/delegation-token.service.js';

describe('AiAssistant HTTP & NestJS DI Integration (Real AppModule + Express 5)', () => {
  let app: INestApplication;
  let delegationTokenService: DelegationTokenService;
  const originalFetch = globalThis.fetch;

  const internalApiKey =
    process.env.MCP_SERVER_INTERNAL_API_KEY || 'test-internal-mcp-key-min-16';

  beforeAll(async () => {
    process.env.MCP_SERVER_INTERNAL_API_KEY = internalApiKey;
    process.env.AI_DELEGATION_JWT_SECRET =
      process.env.AI_DELEGATION_JWT_SECRET ||
      'test-delegation-secret-at-least-32-chars';
    process.env.AGENT_CORE_BASE_URL =
      process.env.AGENT_CORE_BASE_URL || 'http://127.0.0.1:3001';

    const prismaMock = {
      $connect: vi.fn().mockResolvedValue(undefined),
      $disconnect: vi.fn().mockResolvedValue(undefined),
      databaseBackup: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      rolePermission: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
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
    delegationTokenService = nestApp.get(DelegationTokenService);
  }, 30_000);

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('boots full AppModule DI container and answers health check', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/test-health')
      .expect(200);

    expect(res.body.data.status).toBe('ok');
  });

  it('rejects non-whitelisted DTO fields on POST /api/v1/ai/guest/chat via ValidationPipe + AllExceptionsFilter', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/ai/guest/chat')
      .send({ prompt: 'Xin chao', unknownHack: true })
      .expect(400);

    expect(res.body.code).toBeDefined();
  });

  it('pipes real SSE response from POST /api/v1/ai/guest/chat without wrapping it in ResponseInterceptor', async () => {
    const sseBody =
      'data: {"type":"text-delta","delta":"Ok"}\n\ndata: [DONE]\n\n';
    globalThis.fetch = vi.fn().mockResolvedValue(
      new globalThis.Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(sseBody));
            controller.close();
          },
        }),
        {
          status: 200,
          headers: {
            'content-type': 'text/event-stream; charset=utf-8',
            'x-playground-session': 'guest-http-sess-1',
          },
        },
      ),
    );

    const res = await request(app.getHttpServer())
      .post('/api/v1/ai/guest/chat')
      .send({ prompt: 'Tim ao thun den' })
      .expect(200);

    expect(res.headers['x-accel-buffering']).toBe('no');
    expect(res.headers['x-playground-session']).toBe('guest-http-sess-1');
    expect(res.text).toBe(sseBody);
  });

  it('rejects unauthenticated POST /api/v1/ai/chat with 401 from JwtAuthGuard', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/ai/chat')
      .send({ prompt: 'Xem gio hang' })
      .expect(401);
  });

  it('rejects /api/v1/internal/mcp/customer missing X-Internal-Api-Key with 403 AI-004', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/internal/mcp/customer')
      .send({})
      .expect(403);

    expect(res.body.code).toBe('AI-004');
  });

  it('rejects raw User JWT at /api/v1/internal/mcp/customer with 403 AI-005', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/internal/mcp/customer')
      .set('X-Internal-Api-Key', internalApiKey)
      .set('Authorization', 'Bearer not-a-valid-delegation-jwt')
      .send({})
      .expect(403);

    expect(res.body.code).toBe('AI-005');
  });

  it('handles real MCP StreamableHTTP JSON-RPC initialize through Express 5 body parser at /api/v1/internal/mcp/guest', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/internal/mcp/guest')
      .set('X-Internal-Api-Key', internalApiKey)
      .set('Accept', 'application/json, text/event-stream')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'supertest-client', version: '1.0.0' },
        },
      });

    expect(res.status).toBe(200);
    expect(res.text).toContain('ecom-mcp-guest');
  });

  it('handles real MCP tools/list for authenticated customer delegation token at /api/v1/internal/mcp/customer', async () => {
    const token = await delegationTokenService.mintToken('cust-e2e-1', [
      'catalog:read',
      'cart:write',
      'order:read',
    ]);

    const res = await request(app.getHttpServer())
      .post('/api/v1/internal/mcp/customer')
      .set('X-Internal-Api-Key', internalApiKey)
      .set('Authorization', `Bearer ${token}`)
      .set('Accept', 'application/json, text/event-stream')
      .send({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: {},
      });

    expect(res.status).toBe(200);
    expect(res.text).toContain('prepare_checkout_draft');
  });
});
