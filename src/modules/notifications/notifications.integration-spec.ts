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
import { randomUUID } from 'node:crypto';
import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  CredentialProvider,
  UserRole,
  UserStatus,
  VoucherType,
} from '@prisma/client';
import { ClsModule } from 'nestjs-cls';
import {
  DatabaseModule,
  EVENT_BUS,
  EventBusModule,
  JobQueueModule,
  NotificationErrorCodes,
  PrismaService,
  RedisModule,
  RedisService,
  snowflake,
  TokenModule,
  WEBSOCKET_DISPATCHER,
  type IEventBus,
  type IWebSocketDispatcher,
} from '@/core/index.js';
import { PrismaOutboxStore } from '../orders/infrastructure/database/prisma-outbox.store.js';
import {
  buildSupportTicketCode,
  SupportSenderType,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketMessage,
  SupportTicketStatus,
} from '../support/domain/index.js';
import { PrismaSupportTicketRepository } from '../support/infrastructure/database/prisma-support-ticket.repository.js';
import { AdminVoucherService } from '../vouchers/application/services/admin-voucher.service.js';
import {
  NotificationCategory,
  NotificationScope,
  NotificationTargetType,
  NotificationType,
} from './domain/index.js';
import { NotificationQueryService } from './application/index.js';
import { NotificationsModule } from './notifications.module.js';
import { NotificationWsEvent } from './presentation/realtime/notification-ws.events.js';

describe('Notifications End-to-End Pipeline (Postgres + Redis + Outbox + EventBus + JobQueue)', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let redis: RedisService;
  let outboxStore: PrismaOutboxStore;
  let bus: IEventBus;
  let supportRepo: PrismaSupportTicketRepository;
  let voucherService: AdminVoucherService;
  let queryService: NotificationQueryService;
  let wsSpy: {
    emitToRoom: ReturnType<typeof vi.fn>;
    emitToRooms: ReturnType<typeof vi.fn>;
    emitToUser: ReturnType<typeof vi.fn>;
    emitToUsers: ReturnType<typeof vi.fn>;
    emitToPermission: ReturnType<typeof vi.fn>;
  };

  const customerActiveId = randomUUID();
  const customerSuspendedId = randomUUID();
  const supportStaffId = randomUUID();
  const createdTicketIds: string[] = [];
  const createdVoucherIds: string[] = [];

  async function flushOutbox(): Promise<number> {
    const result = await outboxStore.claimBatch(50, (row) =>
      bus.publish({
        id: row.id,
        name: row.type,
        occurredAt: row.createdAt,
        data: row.payload,
      }),
    );
    return result.sent;
  }

  beforeAll(async () => {
    wsSpy = {
      emitToRoom: vi.fn(),
      emitToRooms: vi.fn(),
      emitToUser: vi.fn(),
      emitToUsers: vi.fn(),
      emitToPermission: vi.fn(),
    };

    @Global()
    @Module({
      providers: [
        {
          provide: WEBSOCKET_DISPATCHER,
          useValue: wsSpy satisfies IWebSocketDispatcher,
        },
      ],
      exports: [WEBSOCKET_DISPATCHER],
    })
    class TestGlobalWebSocketModule {}

    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        ClsModule.forRoot({ global: true, middleware: { mount: false } }),
        JwtModule.register({
          global: true,
          secret: 'test-secret-key-at-least-32-chars-long',
        }),
        DatabaseModule,
        RedisModule,
        TokenModule,
        EventBusModule,
        JobQueueModule,
        TestGlobalWebSocketModule,
        NotificationsModule,
      ],
      providers: [
        PrismaOutboxStore,
        PrismaSupportTicketRepository,
        AdminVoucherService,
      ],
    }).compile();

    await moduleRef.init();

    prisma = moduleRef.get(PrismaService);
    redis = moduleRef.get(RedisService);
    outboxStore = moduleRef.get(PrismaOutboxStore);
    bus = moduleRef.get<IEventBus>(EVENT_BUS);
    supportRepo = moduleRef.get(PrismaSupportTicketRepository);
    voucherService = moduleRef.get(AdminVoucherService);
    queryService = moduleRef.get(NotificationQueryService);

    for (const [id, email, role, status] of [
      [
        customerActiveId,
        `e2e-cust-${customerActiveId}@test.local`,
        UserRole.CUSTOMER,
        UserStatus.ACTIVE,
      ],
      [
        customerSuspendedId,
        `e2e-susp-${customerSuspendedId}@test.local`,
        UserRole.CUSTOMER,
        UserStatus.SUSPENDED,
      ],
      [
        supportStaffId,
        `e2e-cskh-${supportStaffId}@test.local`,
        UserRole.CUSTOMER_SUPPORT,
        UserStatus.ACTIVE,
      ],
    ] as const) {
      await prisma.user.create({
        data: {
          id,
          displayName: 'E2E User',
          role,
          status,
          credentials: {
            create: {
              id: `cred_${snowflake.nextId()}`,
              provider: CredentialProvider.EMAIL,
              identifier: email,
            },
          },
        },
      });
    }
  }, 30_000);

  beforeEach(async () => {
    vi.clearAllMocks();
    await prisma.notification.deleteMany({
      where: {
        userId: {
          in: [customerActiveId, customerSuspendedId, supportStaffId],
        },
      },
    });
    await prisma.outboxEvent.deleteMany({});
    await prisma.inboxMessage.deleteMany({
      where: { source: { startsWith: 'notifications.' } },
    });
  });

  afterAll(async () => {
    if (!prisma) {
      await moduleRef?.close();
      return;
    }
    for (const vId of createdVoucherIds) {
      await redis.del(`voucher:notify:cooldown:${vId}`).catch(() => undefined);
    }
    if (createdTicketIds.length > 0) {
      await prisma.supportTicket.deleteMany({
        where: { id: { in: createdTicketIds } },
      });
    }
    if (createdVoucherIds.length > 0) {
      await prisma.voucher.deleteMany({
        where: { id: { in: createdVoucherIds } },
      });
    }
    await prisma.user.deleteMany({
      where: {
        id: { in: [customerActiveId, customerSuspendedId, supportStaffId] },
      },
    });
    await prisma.outboxEvent.deleteMany({});
    await prisma.inboxMessage.deleteMany({
      where: { source: { startsWith: 'notifications.' } },
    });
    await moduleRef?.close();
  });

  it('delivers Support Ticket Outbox -> Notification -> WS and strictly blocks internal notes', async () => {
    const rawId = snowflake.nextId();
    const ticketId = `tkt_${rawId}`;
    createdTicketIds.push(ticketId);

    const ticket = await supportRepo.create(
      SupportTicket.create({
        id: ticketId,
        ticketCode: buildSupportTicketCode(rawId),
        userId: customerActiveId,
        customer: {
          id: customerActiveId,
          displayName: 'Khách Active',
          email: 'cust@test.local',
        },
        subject: 'Kiểm tra đơn thiếu hàng',
        category: SupportTicketCategory.ORDER_ISSUE,
        initialMessage: SupportTicketMessage.create({
          id: `tmsg_${snowflake.nextId()}`,
          senderType: SupportSenderType.CUSTOMER,
          senderId: customerActiveId,
          senderName: 'Khách Active',
          body: 'Đơn hàng giao thiếu 1 áo.',
        }),
      }),
    );

    expect(await flushOutbox()).toBe(1);

    // Staff receives ADMIN notification; customer receives nothing yet
    const staffPage = await queryService.list({
      userId: supportStaffId,
      scope: NotificationScope.ADMIN,
    });
    expect(staffPage.data).toHaveLength(1);
    expect(staffPage.data[0]).toMatchObject({
      type: NotificationType.SUPPORT_TICKET_CREATED,
      targetType: NotificationTargetType.SUPPORT_TICKET,
      targetId: ticket.id,
    });
    expect(
      await queryService.getUnreadCount(
        customerActiveId,
        NotificationScope.CUSTOMER,
      ),
    ).toBe(0);

    // Internal note by staff MUST NOT write OutboxEvent or notify customer
    await supportRepo.appendStaffReplyAtomic({
      ticketId: ticket.id,
      staffId: supportStaffId,
      expectedVersion: ticket.version,
      nextStatus: SupportTicketStatus.IN_PROGRESS,
      isInternal: true,
      message: SupportTicketMessage.create({
        id: `tmsg_${snowflake.nextId()}`,
        senderType: SupportSenderType.STAFF,
        senderId: supportStaffId,
        senderName: 'CSKH 1',
        body: 'Note nội bộ: check camera kho',
        isInternal: true,
      }),
    });
    expect(await flushOutbox()).toBe(0);
    expect(
      await queryService.getUnreadCount(
        customerActiveId,
        NotificationScope.CUSTOMER,
      ),
    ).toBe(0);

    // Public reply by staff MUST create OutboxEvent, persist CUSTOMER notification & emit WS
    await supportRepo.appendStaffReplyAtomic({
      ticketId: ticket.id,
      staffId: supportStaffId,
      expectedVersion: ticket.version + 1,
      nextStatus: SupportTicketStatus.WAITING_CUSTOMER,
      isInternal: false,
      message: SupportTicketMessage.create({
        id: `tmsg_${snowflake.nextId()}`,
        senderType: SupportSenderType.STAFF,
        senderId: supportStaffId,
        senderName: 'CSKH 1',
        body: 'Shop đã gửi bổ sung cho bạn rồi nhé!',
        isInternal: false,
      }),
    });
    expect(await flushOutbox()).toBe(1);

    const custPage = await queryService.list({
      userId: customerActiveId,
      scope: NotificationScope.CUSTOMER,
      category: NotificationCategory.SUPPORT,
    });
    expect(custPage.data).toHaveLength(1);
    expect(custPage.data[0].type).toBe(NotificationType.SUPPORT_STAFF_REPLIED);
    expect(custPage.data[0].payload).toMatchObject({
      ticketCode: ticket.ticketCode,
      senderName: 'CSKH 1',
      preview: 'Shop đã gửi bổ sung cho bạn rồi nhé!',
    });
    expect(wsSpy.emitToUser).toHaveBeenCalledWith(
      customerActiveId,
      NotificationWsEvent.NEW,
      expect.objectContaining({
        notification: expect.objectContaining({
          targetType: NotificationTargetType.SUPPORT_TICKET,
          targetId: ticket.id,
        }),
      }),
    );
  });

  it('broadcasts voucher to ACTIVE customers only and enforces Redis 5-minute cooldown', async () => {
    const code = `E2E${snowflake.nextId().slice(-6)}`;
    const now = Date.now();
    const created = await voucherService.createVoucher({
      code,
      name: 'Voucher E2E Test',
      type: VoucherType.FIXED_AMOUNT,
      value: 30000,
      minOrderValue: 100000,
      totalLimit: 100,
      perUserLimit: 1,
      startsAt: new Date(now - 3600_000).toISOString(),
      endsAt: new Date(now + 86400_000).toISOString(),
      active: true,
      notifyCustomers: true,
    });
    createdVoucherIds.push(created.id);

    expect(await flushOutbox()).toBe(1);

    const activeList = await queryService.list({
      userId: customerActiveId,
      scope: NotificationScope.CUSTOMER,
      category: NotificationCategory.VOUCHER,
    });
    expect(activeList.data).toHaveLength(1);
    expect(activeList.data[0]).toMatchObject({
      type: NotificationType.VOUCHER_PUBLISHED,
      targetType: NotificationTargetType.VOUCHER,
      targetId: created.id,
      payload: expect.objectContaining({
        voucherCode: code,
        discountValue: 30000,
      }),
    });

    // Suspended customer must NOT receive voucher broadcast
    const suspendedUnread = await queryService.getUnreadCount(
      customerSuspendedId,
      NotificationScope.CUSTOMER,
    );
    expect(suspendedUnread).toBe(0);

    // Calling notifyVoucher immediately afterward must hit Redis cooldown (NTF-003)
    await expect(
      voucherService.notifyVoucher(created.id),
    ).rejects.toMatchObject({
      code: NotificationErrorCodes.VOUCHER_NOTIFY_COOLDOWN.code,
    });
  });
});
