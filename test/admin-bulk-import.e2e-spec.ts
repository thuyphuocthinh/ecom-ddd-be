import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'crypto';
import { ClsService } from 'nestjs-cls';
import { AppModule } from '../src/app.module.js';
import {
  PrismaService,
  AllExceptionsFilter,
  ResponseInterceptor,
  RedisService,
  EMAIL_SENDER,
  HashUtil,
  snowflake,
} from '../src/core/index.js';
import { SessionIssuer } from '../src/modules/auth/application/index.js';
import { CommandBus } from '@nestjs/cqrs';
import { ProcessCsvImportCommand } from '../src/modules/catalog/application/commands/process-csv-import.command.js';
import { existsSync, unlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const API = '/api/v1';
const PASSWORD = 'Sunny-Giraffe-42!';
const CLIENT = { ip: '203.0.113.7', userAgent: 'e2e' };

describe('Admin Bulk CSV Import (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let issuer: SessionIssuer;
  let commandBus: CommandBus;

  const http = () => request(app.getHttpServer());
  const authed = (token: string) => ({ Authorization: `Bearer ${token}` });

  let adminToken: string;
  let customerToken: string;
  let adminId: string;
  let customerId: string;

  const createUser = async (
    email: string,
    role: 'CUSTOMER' | 'ADMIN' = 'CUSTOMER',
  ) => {
    const id = randomUUID();
    await prisma.user.create({
      data: {
        id,
        role,
        displayName: email,
        credentials: {
          create: [
            {
              id: randomUUID(),
              provider: 'EMAIL',
              identifier: email,
              secret: await HashUtil.hashPassword(PASSWORD),
            },
          ],
        },
      },
    });
    return id;
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(EMAIL_SENDER)
      .useValue({ send: () => Promise.resolve() })
      .compile();

    app = moduleFixture.createNestApplication();
    const cls = app.get(ClsService);
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter(cls));
    app.useGlobalInterceptors(new ResponseInterceptor());

    await app.init();

    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    issuer = app.get(SessionIssuer);
    commandBus = app.get(CommandBus);

    // Clean DB
    await prisma.csvImport.deleteMany();
    await prisma.skuStock.deleteMany();
    await prisma.sku.deleteMany();
    await prisma.product.deleteMany();
    await prisma.voucher.deleteMany();
    await prisma.user.deleteMany();
    await redis.getClient().flushdb();

    // Create Admin and Customer users
    adminId = await createUser('admin_bulk_import@example.com', 'ADMIN');
    customerId = await createUser(
      'customer_bulk_import@example.com',
      'CUSTOMER',
    );

    const adminSession = await issuer.start(
      { id: adminId, role: 'ADMIN', status: 'ACTIVE' },
      CLIENT,
    );
    adminToken = adminSession.accessToken;

    const customerSession = await issuer.start(
      { id: customerId, role: 'CUSTOMER', status: 'ACTIVE' },
      CLIENT,
    );
    customerToken = customerSession.accessToken;
  });

  afterAll(async () => {
    await prisma.csvImport.deleteMany();
    await prisma.skuStock.deleteMany();
    await prisma.sku.deleteMany();
    await prisma.product.deleteMany();
    await prisma.voucher.deleteMany();
    await prisma.user.deleteMany();
    await app.close();
  });

  describe('Security & Role Protection', () => {
    it('should return 401 Unauthorized when no token is provided', async () => {
      const res = await http()
        .post(`${API}/admin/imports/SPU`)
        .attach('file', Buffer.from('name,slug,categoryId\n'), 'test.csv');

      expect(res.status).toBe(401);
    });

    it('should return 403 Forbidden when a CUSTOMER token is used', async () => {
      const res = await http()
        .post(`${API}/admin/imports/SPU`)
        .set(authed(customerToken))
        .attach('file', Buffer.from('name,slug,categoryId\n'), 'test.csv');

      expect(res.status).toBe(403);
    });
  });

  describe('Header Validation (< 100ms rejection)', () => {
    it('should return 422 Unprocessable Entity when required headers are missing', async () => {
      const invalidCsv = 'name,description\nProduct 1,Description 1\n';
      const res = await http()
        .post(`${API}/admin/imports/SPU`)
        .set(authed(adminToken))
        .attach('file', Buffer.from(invalidCsv), 'invalid_headers.csv');

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('CSV-001');
      expect(res.body.errors.missingHeaders).toContain('categoryId');
    });

    it('should return 400 Bad Request when resource type is unsupported', async () => {
      const res = await http()
        .post(`${API}/admin/imports/UNKNOWN_TYPE`)
        .set(authed(adminToken))
        .attach('file', Buffer.from('a,b,c\n'), 'test.csv');

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('CSV-003');
    });
  });

  describe('Full Request-Reply Workflow (SPU & Voucher)', () => {
    it('should return 202 Accepted with Location header for valid SPU upload', async () => {
      // 1. Create a category first
      const categoryId = snowflake.nextId();
      const categorySlug = `cat-bulk-${randomUUID().slice(0, 8)}`;
      await prisma.category.create({
        data: {
          id: categoryId,
          name: 'Điện thoại',
          slug: categorySlug,
          path: categoryId,
        },
      });

      const validSpuCsv =
        'name,slug,categoryId,description,status\n' +
        `iPhone 15,iphone-15,${categoryId},Apple iPhone 15 128GB,PUBLISHED\n` +
        `Samsung S24,samsung-s24,${categoryId},Samsung Galaxy S24,PUBLISHED\n`;

      const res = await http()
        .post(`${API}/admin/imports/SPU`)
        .set(authed(adminToken))
        .attach('file', Buffer.from(validSpuCsv), 'spu_test.csv');

      expect(res.status).toBe(202);
      expect(res.headers['location']).toBeDefined();
      expect(res.headers['retry-after']).toBe('5');
      expect(res.body.data.status).toBe('QUEUED');

      const importId = res.body.data.id;

      // 2. Poll Status
      const statusRes = await http()
        .get(`${API}/admin/imports/${importId}`)
        .set(authed(adminToken));

      expect(statusRes.status).toBe(200);
      expect(statusRes.body.data.id).toBe(importId);
      expect(statusRes.body.data.resourceType).toBe('SPU');

      // 3. Trigger worker command to process the import
      await commandBus.execute(new ProcessCsvImportCommand(importId));

      // 4. Verify products created in database
      const p1 = await prisma.product.findUnique({
        where: { slug: 'iphone-15' },
      });
      expect(p1).not.toBeNull();
      expect(p1!.name).toBe('iPhone 15');

      const p2 = await prisma.product.findUnique({
        where: { slug: 'samsung-s24' },
      });
      expect(p2).not.toBeNull();
      expect(p2!.name).toBe('Samsung S24');

      // 5. Verify final import status is SUCCEEDED
      const finalStatusRes = await http()
        .get(`${API}/admin/imports/${importId}`)
        .set(authed(adminToken));

      expect(finalStatusRes.body.data.status).toBe('SUCCEEDED');
      expect(finalStatusRes.body.data.importedRows).toBe(2);
      expect(finalStatusRes.body.data.errorRows).toBe(0);
    });

    it('should generate errors.csv and allow downloading when rows have invalid data', async () => {
      const voucherCsv =
        'code,name,type,value,totalLimit,startsAt,endsAt\n' +
        'VALID10,Valid voucher,FIXED,10000,100,2026-06-01T00:00:00Z,2026-06-30T00:00:00Z\n' +
        'INVALID_EXP,Wrong dates,PERCENTAGE,20,50,2026-07-01T00:00:00Z,2026-06-01T00:00:00Z\n';

      const res = await http()
        .post(`${API}/admin/imports/VOUCHER`)
        .set(authed(adminToken))
        .attach('file', Buffer.from(voucherCsv), 'vouchers.csv');

      expect(res.status).toBe(202);
      const importId = res.body.data.id;

      // Process
      await commandBus.execute(new ProcessCsvImportCommand(importId));

      // Check status: imported 1, error 1
      const statusRes = await http()
        .get(`${API}/admin/imports/${importId}`)
        .set(authed(adminToken));

      expect(statusRes.body.data.status).toBe('SUCCEEDED');
      expect(statusRes.body.data.importedRows).toBe(1);
      expect(statusRes.body.data.errorRows).toBe(1);
      expect(statusRes.body.data.errorReportUrl).toBe(
        `/api/v1/admin/imports/${importId}/errors`,
      );

      // Download errors.csv
      const errorDownloadRes = await http()
        .get(`${API}/admin/imports/${importId}/errors`)
        .set(authed(adminToken));

      expect(errorDownloadRes.status).toBe(200);
      expect(errorDownloadRes.headers['content-type']).toContain('text/csv');
      expect(errorDownloadRes.text).toContain('INVALID_EXP');
      expect(errorDownloadRes.text).toContain('INVALID_DATA');
    });
  });
});
