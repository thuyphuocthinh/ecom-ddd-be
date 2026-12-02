import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'crypto';
import { CredentialProvider, UserRole } from '@prisma/client';
import { PrismaService, snowflake } from '@/core/index.js';
import {
  buildSupportTicketCode,
  ClaimTicketOutcome,
  StaffReplyOutcome,
  SupportSenderType,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketMessage,
  SupportTicketStatus,
} from '../../domain/index.js';
import { PrismaSupportTicketRepository } from './prisma-support-ticket.repository.js';

describe('PrismaSupportTicketRepository (Postgres atomic concurrency)', () => {
  const prisma = new PrismaService();
  const repo = new PrismaSupportTicketRepository(prisma);

  const customerId = randomUUID();
  const staffAId = randomUUID();
  const staffBId = randomUUID();
  const createdTicketIds: string[] = [];

  async function seedUser(
    id: string,
    displayName: string,
    email: string,
    role: UserRole,
  ) {
    await prisma.user.create({
      data: {
        id,
        displayName,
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

  async function createTicket(subject: string): Promise<SupportTicket> {
    const rawId = snowflake.nextId();
    const ticketId = `tkt_${rawId}`;
    createdTicketIds.push(ticketId);
    return repo.create(
      SupportTicket.create({
        id: ticketId,
        ticketCode: buildSupportTicketCode(rawId),
        userId: customerId,
        customer: {
          id: customerId,
          displayName: 'Test Customer',
          email: `cust-${customerId}@test.local`,
        },
        subject,
        category: SupportTicketCategory.ORDER_ISSUE,
        initialMessage: SupportTicketMessage.create({
          id: `tmsg_${snowflake.nextId()}`,
          senderType: SupportSenderType.CUSTOMER,
          senderId: customerId,
          senderName: 'Test Customer',
          body: 'Đơn hàng cần hỗ trợ kiểm tra',
        }),
      }),
    );
  }

  beforeAll(async () => {
    await prisma.$connect();
    await seedUser(
      customerId,
      'Test Customer',
      `cust-${customerId}@test.local`,
      UserRole.CUSTOMER,
    );
    await seedUser(
      staffAId,
      'CSKH A',
      `staff-a-${staffAId}@test.local`,
      UserRole.CUSTOMER_SUPPORT,
    );
    await seedUser(
      staffBId,
      'CSKH B',
      `staff-b-${staffBId}@test.local`,
      UserRole.CUSTOMER_SUPPORT,
    );
  });

  afterAll(async () => {
    if (createdTicketIds.length > 0) {
      await prisma.supportTicket.deleteMany({
        where: { id: { in: createdTicketIds } },
      });
    }
    await prisma.user.deleteMany({
      where: { id: { in: [customerId, staffAId, staffBId] } },
    });
    await prisma.$disconnect();
  });

  it('allows strictly ONE staff to win when 2 staff claim the same ticket concurrently', async () => {
    const ticket = await createTicket('Race test claim');

    const [resA, resB] = await Promise.all([
      repo.claimAtomic(ticket.id, staffAId),
      repo.claimAtomic(ticket.id, staffBId),
    ]);

    const outcomes = [resA.outcome, resB.outcome].sort();
    expect(outcomes).toEqual(
      [
        ClaimTicketOutcome.ALREADY_CLAIMED_BY_OTHER,
        ClaimTicketOutcome.CLAIMED,
      ].sort(),
    );

    const persisted = await repo.findById(ticket.id);
    expect(persisted?.status).toBe(SupportTicketStatus.IN_PROGRESS);
    expect(persisted?.version).toBe(2);
    expect([staffAId, staffBId]).toContain(persisted?.assignedToId);

    // Double-click by the winning staff is idempotent
    const winnerId = persisted!.assignedToId!;
    const retry = await repo.claimAtomic(ticket.id, winnerId);
    expect(retry.outcome).toBe(ClaimTicketOutcome.CLAIMED);
  });

  it('allows strictly ONE staff reply when 2 staff reply concurrently to an unassigned ticket', async () => {
    const ticket = await createTicket('Race test staff reply');

    const [resA, resB] = await Promise.all([
      repo.appendStaffReplyAtomic({
        ticketId: ticket.id,
        staffId: staffAId,
        expectedVersion: ticket.version,
        nextStatus: SupportTicketStatus.WAITING_CUSTOMER,
        message: SupportTicketMessage.create({
          id: `tmsg_${snowflake.nextId()}`,
          senderType: SupportSenderType.STAFF,
          senderId: staffAId,
          senderName: 'CSKH A',
          body: 'CSKH A trả lời',
        }),
      }),
      repo.appendStaffReplyAtomic({
        ticketId: ticket.id,
        staffId: staffBId,
        expectedVersion: ticket.version,
        nextStatus: SupportTicketStatus.WAITING_CUSTOMER,
        message: SupportTicketMessage.create({
          id: `tmsg_${snowflake.nextId()}`,
          senderType: SupportSenderType.STAFF,
          senderId: staffBId,
          senderName: 'CSKH B',
          body: 'CSKH B trả lời',
        }),
      }),
    ]);

    const outcomes = [resA.outcome, resB.outcome].sort();
    expect(outcomes).toEqual(
      [
        StaffReplyOutcome.ALREADY_CLAIMED_BY_OTHER,
        StaffReplyOutcome.REPLIED,
      ].sort(),
    );

    const persisted = await repo.findById(ticket.id);
    // 1 initial customer message + strictly 1 staff reply (loser did NOT insert)
    expect(persisted?.messages).toHaveLength(2);
    expect(persisted?.version).toBe(2);
  });

  it('rejects stale version in updateByAdminAtomic (OCC)', async () => {
    const ticket = await createTicket('OCC version test');

    const ok = await repo.updateByAdminAtomic({
      ticketId: ticket.id,
      expectedVersion: 1,
      status: SupportTicketStatus.RESOLVED,
    });
    expect(ok?.version).toBe(2);

    const stale = await repo.updateByAdminAtomic({
      ticketId: ticket.id,
      expectedVersion: 1,
      status: SupportTicketStatus.CLOSED,
    });
    expect(stale).toBeNull();
  });
});
