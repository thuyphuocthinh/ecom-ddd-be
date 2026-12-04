import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { CredentialProvider, UserRole } from '@prisma/client';
import { PrismaService, snowflake } from '@/core/index.js';
import {
  NotificationCategory,
  NotificationScope,
  NotificationTargetType,
  NotificationType,
  type CreateNotificationDraft,
} from '../../domain/index.js';
import { PrismaNotificationRepository } from './prisma-notification.repository.js';

describe('PrismaNotificationRepository (Postgres UNNEST + Keyset + Scope isolation)', () => {
  const prisma = new PrismaService();
  const repo = new PrismaNotificationRepository(prisma);

  const userA = randomUUID();
  const userB = randomUUID();

  beforeAll(async () => {
    await prisma.$connect();
    for (const [id, email, role] of [
      [userA, `ntf-a-${userA}@test.local`, UserRole.ADMIN],
      [userB, `ntf-b-${userB}@test.local`, UserRole.CUSTOMER],
    ] as const) {
      await prisma.user.create({
        data: {
          id,
          displayName: 'Notification Test User',
          role,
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
  });

  beforeEach(async () => {
    await prisma.notification.deleteMany({
      where: { userId: { in: [userA, userB] } },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { id: { in: [userA, userB] } },
    });
    await prisma.$disconnect();
  });

  function makeDraft(
    overrides: Partial<CreateNotificationDraft> = {},
  ): CreateNotificationDraft {
    return {
      id: `ntf_${snowflake.nextId()}`,
      userId: userA,
      scope: NotificationScope.CUSTOMER,
      category: NotificationCategory.ORDER,
      type: NotificationType.ORDER_CREATED,
      targetType: NotificationTargetType.ORDER,
      targetId: 'ord_test_1',
      title: 'Đặt hàng thành công',
      body: 'Đơn hàng #ord_test_1 đã được tạo.',
      payload: { orderStatus: 'PENDING' },
      dedupeKey: `evt-${snowflake.nextId()}:CUSTOMER`,
      ...overrides,
    };
  }

  it('deduplicates repeated inserts via UNNEST ON CONFLICT (userId, dedupeKey) DO NOTHING RETURNING *', async () => {
    const draft = makeDraft({ dedupeKey: 'evt-fixed:CUSTOMER' });

    const first = await repo.insertManyReturningInserted([draft]);
    expect(first).toHaveLength(1);
    expect(first[0].id).toBe(draft.id);

    const second = await repo.insertManyReturningInserted([
      { ...draft, id: `ntf_${snowflake.nextId()}` },
    ]);
    expect(second).toEqual([]);
  });

  it('isolates CUSTOMER and ADMIN scopes on the same userId and paginates keyset without drift', async () => {
    const drafts: CreateNotificationDraft[] = [];
    for (let i = 0; i < 35; i++) {
      drafts.push(
        makeDraft({
          scope: NotificationScope.CUSTOMER,
          targetId: `ord_${i}`,
          dedupeKey: `evt-page-${i}:CUSTOMER`,
        }),
      );
    }
    // Same user also receives 2 ADMIN notifications
    drafts.push(
      makeDraft({
        scope: NotificationScope.ADMIN,
        targetId: 'ord_admin_1',
        dedupeKey: 'evt-admin-1:ADMIN',
      }),
      makeDraft({
        scope: NotificationScope.ADMIN,
        targetId: 'ord_admin_2',
        dedupeKey: 'evt-admin-2:ADMIN',
      }),
    );

    const inserted = await repo.insertManyReturningInserted(drafts);
    expect(inserted).toHaveLength(37);

    const page1 = await repo.listByUserKeyset({
      userId: userA,
      scope: NotificationScope.CUSTOMER,
      limit: 20,
    });
    expect(page1.data).toHaveLength(20);
    expect(page1.meta.hasMore).toBe(true);
    expect(page1.meta.nextCursor).toBeTruthy();

    const page2 = await repo.listByUserKeyset({
      userId: userA,
      scope: NotificationScope.CUSTOMER,
      cursor: page1.meta.nextCursor!,
      limit: 20,
    });
    expect(page2.data).toHaveLength(15);
    expect(page2.meta.hasMore).toBe(false);
    expect(page2.meta.nextCursor).toBeNull();

    const allIds = [...page1.data, ...page2.data].map((n) => n.id);
    expect(new Set(allIds).size).toBe(35);

    // Filter mismatch on cursor throws VALIDATION_ERROR
    await expect(
      repo.listByUserKeyset({
        userId: userA,
        scope: NotificationScope.CUSTOMER,
        category: NotificationCategory.SUPPORT,
        cursor: page1.meta.nextCursor!,
        limit: 20,
      }),
    ).rejects.toThrow();

    // ADMIN scope stays untouched
    const adminUnread = await repo.countUnread(userA, NotificationScope.ADMIN);
    expect(adminUnread).toBe(2);
  });

  it('marks single notification read idempotently and marks all by scope/category', async () => {
    const [n1, n2, nAdmin] = await repo.insertManyReturningInserted([
      makeDraft({
        category: NotificationCategory.ORDER,
        dedupeKey: 'm1:CUSTOMER',
      }),
      makeDraft({
        category: NotificationCategory.VOUCHER,
        targetType: NotificationTargetType.VOUCHER,
        targetId: 'vou_1',
        dedupeKey: 'm2:CUSTOMER',
      }),
      makeDraft({
        scope: NotificationScope.ADMIN,
        category: NotificationCategory.ORDER,
        dedupeKey: 'm3:ADMIN',
      }),
    ]);

    // Wrong user cannot read userA's notification
    const forbidden = await repo.markRead({
      id: n1.id,
      userId: userB,
      scope: NotificationScope.CUSTOMER,
    });
    expect(forbidden.found).toBe(false);

    const r1 = await repo.markRead({
      id: n1.id,
      userId: userA,
      scope: NotificationScope.CUSTOMER,
    });
    expect(r1.found).toBe(true);
    expect(r1.unreadCount).toBe(1);

    // Idempotent second markRead preserves readAt
    const r2 = await repo.markRead({
      id: n1.id,
      userId: userA,
      scope: NotificationScope.CUSTOMER,
    });
    expect(r2.readAt?.toISOString()).toBe(r1.readAt?.toISOString());

    const markAllVoucher = await repo.markAllRead({
      userId: userA,
      scope: NotificationScope.CUSTOMER,
      category: NotificationCategory.VOUCHER,
    });
    expect(markAllVoucher.updatedCount).toBe(1);
    expect(markAllVoucher.unreadCount).toBe(0);

    // n2 is read, nAdmin in ADMIN scope remains unread
    expect(await repo.countUnread(userA, NotificationScope.ADMIN)).toBe(1);
    expect(n2.id).toBeDefined();
    expect(nAdmin.id).toBeDefined();
  });
});
