import { describe, expect, it, vi } from 'vitest';
import {
  ClaimTicketOutcome,
  StaffReplyOutcome,
  SupportDomainException,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
  type ISupportTicketRepository,
} from '../../domain/index.js';
import type { ISupportUserContactPort } from '../ports/support-user-contact.port.js';
import type { SupportEmailNotifierService } from './support-email-notifier.service.js';
import { SupportTicketService } from './support-ticket.service.js';

function makeTicket(
  overrides: Partial<{
    status: SupportTicketStatus;
    assignedToId: string | null;
    version: number;
  }> = {},
): SupportTicket {
  return SupportTicket.restore({
    id: 'tkt_1',
    ticketCode: 'TK-ABC123',
    userId: 'cust-1',
    orderId: 'ord-1',
    aiSessionId: null,
    subject: 'Đơn giao thiếu sản phẩm',
    category: SupportTicketCategory.ORDER_ISSUE,
    priority: SupportTicketPriority.NORMAL,
    status: overrides.status ?? SupportTicketStatus.OPEN,
    version: overrides.version ?? 1,
    aiHandoverSummary: 'Khách: Đơn thiếu hàng',
    assignedToId: overrides.assignedToId ?? null,
    lastRepliedAt: null,
    resolvedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    customer: {
      id: 'cust-1',
      displayName: 'Nguyễn Văn A',
      email: 'khach@example.com',
    },
    assignedTo: overrides.assignedToId
      ? {
          id: overrides.assignedToId,
          displayName: 'CSKH 1',
          email: 'cskh1@ecom.local',
        }
      : null,
    messageCount: 1,
    messages: [],
  });
}

describe('SupportTicketService', () => {
  function buildDeps() {
    const repo = {
      create: vi.fn(),
      findById: vi.fn(),
      listByUser: vi.fn(),
      listForAdmin: vi.fn(),
      countByStatus: vi.fn(),
      claimAtomic: vi.fn(),
      appendStaffReplyAtomic: vi.fn(),
      appendCustomerReplyAtomic: vi.fn(),
      updateByAdminAtomic: vi.fn(),
    } satisfies ISupportTicketRepository;

    const contacts: ISupportUserContactPort = {
      getContact: vi.fn(async (id: string) => ({
        id,
        displayName: id === 'staff-1' ? 'CSKH 1' : 'Nguyễn Văn A',
        email: id === 'staff-1' ? 'cskh1@ecom.local' : 'khach@example.com',
      })),
    };

    const emailNotifier = {
      notifyStaffReply: vi.fn(async () => undefined),
    } as unknown as SupportEmailNotifierService;

    const service = new SupportTicketService(repo, contacts, emailNotifier);
    return { repo, contacts, emailNotifier, service };
  }

  it('maps ClaimTicketOutcome.ALREADY_CLAIMED_BY_OTHER to SUP-005 conflict', async () => {
    const { repo, service } = buildDeps();
    repo.claimAtomic.mockResolvedValue({
      outcome: ClaimTicketOutcome.ALREADY_CLAIMED_BY_OTHER,
      ticket: makeTicket({ assignedToId: 'staff-1' }),
    });

    await expect(
      service.claimAsStaff('staff-2', 'tkt_1'),
    ).rejects.toMatchObject({
      code: 'SUP-005',
    });
  });

  it('sends email notification only when appendStaffReplyAtomic succeeds with REPLIED', async () => {
    const { repo, emailNotifier, service } = buildDeps();
    const initial = makeTicket();
    const replied = makeTicket({
      status: SupportTicketStatus.WAITING_CUSTOMER,
      assignedToId: 'staff-1',
      version: 2,
    });
    repo.findById.mockResolvedValue(initial);
    repo.appendStaffReplyAtomic.mockResolvedValue({
      outcome: StaffReplyOutcome.REPLIED,
      ticket: replied,
    });

    const out = await service.replyAsStaff('staff-1', 'tkt_1', {
      body: 'CSKH đã tạo đơn giao bù cho bạn.',
    });

    expect(out.version).toBe(2);
    expect(emailNotifier.notifyStaffReply).toHaveBeenCalledTimes(1);
    expect(emailNotifier.notifyStaffReply).toHaveBeenCalledWith(
      expect.objectContaining({
        toEmail: 'khach@example.com',
        ticketCode: 'TK-ABC123',
        staffName: 'CSKH 1',
      }),
    );
  });

  it('does NOT send email when appendStaffReplyAtomic loses race (ALREADY_CLAIMED_BY_OTHER)', async () => {
    const { repo, emailNotifier, service } = buildDeps();
    repo.findById.mockResolvedValue(makeTicket());
    repo.appendStaffReplyAtomic.mockResolvedValue({
      outcome: StaffReplyOutcome.ALREADY_CLAIMED_BY_OTHER,
      ticket: makeTicket({ assignedToId: 'staff-1' }),
    });

    await expect(
      service.replyAsStaff('staff-2', 'tkt_1', { body: 'Trả lời trùng' }),
    ).rejects.toBeInstanceOf(SupportDomainException);
    expect(emailNotifier.notifyStaffReply).not.toHaveBeenCalled();
  });

  it('throws SUP-006 when updateByAdminAtomic returns null due to version mismatch', async () => {
    const { repo, service } = buildDeps();
    repo.findById.mockResolvedValue(makeTicket({ version: 2 }));
    repo.updateByAdminAtomic.mockResolvedValue(null);

    await expect(
      service.updateAsAdmin('tkt_1', {
        status: SupportTicketStatus.RESOLVED,
        expectedVersion: 1,
      }),
    ).rejects.toMatchObject({ code: 'SUP-006' });
  });
});
