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
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { Prisma, UserRole, VoucherType } from '@prisma/client';
import { ClsModule, ClsService } from 'nestjs-cls';
import request from 'supertest';
import {
  AllExceptionsFilter,
  createValidationExceptionFactory,
  IdempotencyService,
  LoggingInterceptor,
  PrismaService,
  RateLimitService,
  RedisService,
  ResponseInterceptor,
  ROLE_PERMISSIONS_MAP,
  RolePermissionCacheService,
  TokenStore,
  WEBSOCKET_DISPATCHER,
} from '@/core/index.js';
import { AdminVoucherService } from '../../../vouchers/application/services/admin-voucher.service.js';
import { AdminVoucherController } from '../../../vouchers/presentation/controllers/admin-voucher.controller.js';
import { NotificationQueryService } from '../../application/services/notification-query.service.js';
import {
  NOTIFICATION_REPOSITORY,
  Notification,
  NotificationCategory,
  NotificationScope,
  NotificationTargetType,
  NotificationType,
  type INotificationRepository,
} from '../../domain/index.js';
import { AdminNotificationController } from './admin-notification.controller.js';
import { NotificationController } from './notification.controller.js';

describe('Notifications & Voucher Notify HTTP / RBAC / Validation', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  let notifRepoMock: {
    insertManyReturningInserted: ReturnType<typeof vi.fn>;
    listByUserKeyset: ReturnType<typeof vi.fn>;
    countUnread: ReturnType<typeof vi.fn>;
    markRead: ReturnType<typeof vi.fn>;
    markAllRead: ReturnType<typeof vi.fn>;
  };
  let prismaMock: {
    voucher: {
      findUnique: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
    };
    outboxEvent: {
      create: ReturnType<typeof vi.fn>;
    };
  };
  let redisMock: {
    setNx: ReturnType<typeof vi.fn>;
    del: ReturnType<typeof vi.fn>;
  };

  function signUser(sub: string, role: UserRole) {
    return jwtService.sign({ sub, role, ver: 0, sid: `sid-${sub}` });
  }

  beforeAll(async () => {
    notifRepoMock = {
      insertManyReturningInserted: vi.fn(async () => []),
      listByUserKeyset: vi.fn(async () => ({
        data: [
          Notification.reconstitute({
            id: 'ntf_1',
            userId: 'cust-1',
            scope: NotificationScope.CUSTOMER,
            category: NotificationCategory.ORDER,
            type: NotificationType.ORDER_CREATED,
            targetType: NotificationTargetType.ORDER,
            targetId: 'ord_1',
            title: 'Đặt hàng thành công',
            body: 'Đơn hàng #ord_1 đã tạo.',
            payload: { orderStatus: 'PENDING' },
            dedupeKey: 'evt-1:CUSTOMER',
            readAt: null,
            createdAt: new Date('2026-12-03T10:00:00.000Z'),
          }),
        ],
        meta: { hasMore: false, nextCursor: null },
      })),
      countUnread: vi.fn(async () => 2),
      markRead: vi.fn(async () => ({
        found: true,
        id: 'ntf_1',
        readAt: new Date('2026-12-03T10:05:00.000Z'),
        unreadCount: 1,
      })),
      markAllRead: vi.fn(async () => ({
        updatedCount: 2,
        readAt: new Date('2026-12-03T10:06:00.000Z'),
        unreadCount: 0,
      })),
    };

    prismaMock = {
      voucher: {
        findUnique: vi.fn(),
        create: vi.fn(),
      },
      outboxEvent: {
        create: vi.fn(),
      },
    };

    redisMock = {
      setNx: vi.fn(async () => true),
      del: vi.fn(async () => undefined),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        ClsModule.forRoot({ global: true, middleware: { mount: false } }),
        JwtModule.register({ secret: 'test-notif-jwt-secret-min-32-chars' }),
      ],
      controllers: [
        NotificationController,
        AdminNotificationController,
        AdminVoucherController,
      ],
      providers: [
        NotificationQueryService,
        AdminVoucherService,
        {
          provide: NOTIFICATION_REPOSITORY,
          useValue: notifRepoMock as unknown as INotificationRepository,
        },
        { provide: PrismaService, useValue: prismaMock },
        { provide: RedisService, useValue: redisMock },
        {
          provide: WEBSOCKET_DISPATCHER,
          useValue: {
            emitToRoom: vi.fn(),
            emitToRooms: vi.fn(),
            emitToUser: vi.fn(),
            emitToUsers: vi.fn(),
            emitToPermission: vi.fn(),
          },
        },
        {
          provide: TokenStore,
          useValue: {
            onRevoke: vi.fn(),
            onBumpVersion: vi.fn(),
            isSessionRevoked: vi.fn(async () => false),
            getTokenVersion: vi.fn(async () => 0),
          },
        },
        {
          provide: RolePermissionCacheService,
          useValue: {
            getPermissions: vi.fn(
              async (role: UserRole) =>
                new Set(ROLE_PERMISSIONS_MAP[role] ?? []),
            ),
          },
        },
        {
          provide: RateLimitService,
          useValue: { check: vi.fn(async () => ({ allowed: true })) },
        },
        {
          provide: IdempotencyService,
          useValue: { check: vi.fn(), complete: vi.fn(), fail: vi.fn() },
        },
      ],
    }).compile();

    const nestApp = moduleRef.createNestApplication<NestExpressApplication>();
    nestApp.setGlobalPrefix('api/v1');

    const clsService = nestApp.get(ClsService);
    // Reflector retrieved to mirror main.ts DI wiring if needed
    nestApp.get(Reflector);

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
      new LoggingInterceptor(clsService),
      new ResponseInterceptor(),
    );

    await nestApp.init();
    app = nestApp;
    jwtService = nestApp.get(JwtService);
  }, 30_000);

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    redisMock.setNx.mockResolvedValue(true);
  });

  it('rejects unauthenticated GET /api/v1/notifications with 401', async () => {
    await request(app.getHttpServer()).get('/api/v1/notifications').expect(401);
  });

  it('scopes GET /api/v1/notifications to CUSTOMER and parses unreadOnly=false cleanly', async () => {
    const token = signUser('cust-1', UserRole.CUSTOMER);

    const res = await request(app.getHttpServer())
      .get('/api/v1/notifications?category=ORDER&unreadOnly=false&limit=15')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(notifRepoMock.listByUserKeyset).toHaveBeenCalledWith({
      userId: 'cust-1',
      scope: NotificationScope.CUSTOMER,
      category: 'ORDER',
      unreadOnly: false,
      cursor: undefined,
      limit: 15,
    });
    expect(res.body.data).toHaveLength(1);
    expect(res.body.meta).toEqual({ hasMore: false, nextCursor: null });
  });

  it('rejects invalid category or oversized limit with 400 VALIDATION_ERROR', async () => {
    const token = signUser('cust-1', UserRole.CUSTOMER);

    await request(app.getHttpServer())
      .get('/api/v1/notifications?category=UNKNOWN&limit=99')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
  });

  it('blocks CUSTOMER role from /api/v1/admin/notifications with 403 AUTH-005', async () => {
    const customerToken = signUser('cust-1', UserRole.CUSTOMER);

    const res = await request(app.getHttpServer())
      .get('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);

    expect(res.body.code).toBe('AUTH-005');
  });

  it('allows staff role on /api/v1/admin/notifications and forces ADMIN scope', async () => {
    const staffToken = signUser('staff-1', UserRole.CUSTOMER_SUPPORT);

    await request(app.getHttpServer())
      .get('/api/v1/admin/notifications/unread-count')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);

    expect(notifRepoMock.countUnread).toHaveBeenCalledWith(
      'staff-1',
      NotificationScope.ADMIN,
    );
  });

  it('returns 404 NTF-001 when marking a non-owned or missing notification as read', async () => {
    const token = signUser('cust-1', UserRole.CUSTOMER);
    notifRepoMock.markRead.mockResolvedValueOnce({
      found: false,
      id: 'ntf_other',
      readAt: null,
      unreadCount: 0,
    });

    const res = await request(app.getHttpServer())
      .patch('/api/v1/notifications/ntf_other/read')
      .set('Authorization', `Bearer ${token}`)
      .expect(404);

    expect(res.body.code).toBe('NTF-001');
  });

  it('enforces permissions, active/expiry status, and 5-minute cooldown on POST /api/v1/admin/vouchers/:id/notify', async () => {
    const supportToken = signUser('staff-sup', UserRole.CUSTOMER_SUPPORT);
    const marketingToken = signUser('staff-mkt', UserRole.MARKETING_STAFF);

    // CUSTOMER_SUPPORT lacks VOUCHERS_UPDATE permission -> 403
    await request(app.getHttpServer())
      .post('/api/v1/admin/vouchers/vou_1/notify')
      .set('Authorization', `Bearer ${supportToken}`)
      .expect(403);

    // Inactive voucher -> 409 NTF-002
    const now = Date.now();
    prismaMock.voucher.findUnique.mockResolvedValueOnce({
      id: 'vou_1',
      code: 'SALE20',
      name: 'Giảm 20%',
      type: VoucherType.PERCENTAGE,
      value: new Prisma.Decimal('20'),
      maxDiscount: null,
      minOrderValue: new Prisma.Decimal('0'),
      totalLimit: 100,
      perUserLimit: 1,
      startsAt: new Date(now - 3600_000),
      endsAt: new Date(now + 3600_000),
      active: false,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    });

    const inactiveRes = await request(app.getHttpServer())
      .post('/api/v1/admin/vouchers/vou_1/notify')
      .set('Authorization', `Bearer ${marketingToken}`)
      .expect(409);
    expect(inactiveRes.body.code).toBe('NTF-002');

    // Active voucher -> 202 Accepted + writes OutboxEvent
    const activeVoucher = {
      id: 'vou_1',
      code: 'SALE20',
      name: 'Giảm 20%',
      type: VoucherType.PERCENTAGE,
      value: new Prisma.Decimal('20'),
      maxDiscount: null,
      minOrderValue: new Prisma.Decimal('0'),
      totalLimit: 100,
      perUserLimit: 1,
      startsAt: new Date(now - 3600_000),
      endsAt: new Date(now + 3600_000),
      active: true,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    };
    prismaMock.voucher.findUnique.mockResolvedValueOnce(activeVoucher);
    prismaMock.outboxEvent.create.mockResolvedValueOnce({ id: 'out_1' });

    const okRes = await request(app.getHttpServer())
      .post('/api/v1/admin/vouchers/vou_1/notify')
      .set('Authorization', `Bearer ${marketingToken}`)
      .expect(202);

    expect(okRes.body.data).toEqual({
      voucherId: 'vou_1',
      code: 'SALE20',
      queued: true,
    });
    expect(prismaMock.outboxEvent.create).toHaveBeenCalledTimes(1);

    // Cooldown active -> 409 NTF-003
    prismaMock.voucher.findUnique.mockResolvedValueOnce(activeVoucher);
    redisMock.setNx.mockResolvedValueOnce(false);
    const cooldownRes = await request(app.getHttpServer())
      .post('/api/v1/admin/vouchers/vou_1/notify')
      .set('Authorization', `Bearer ${marketingToken}`)
      .expect(409);
    expect(cooldownRes.body.code).toBe('NTF-003');
  });
});
