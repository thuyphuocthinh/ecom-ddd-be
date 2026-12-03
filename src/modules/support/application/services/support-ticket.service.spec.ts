import { describe, expect, it, vi } from 'vitest';
import { Permission, WsRoom, type IWebSocketDispatcher } from '@/core/index.js';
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
import { SupportWsEvent } from '../../presentation/realtime/support-ws.events.js';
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
      notifyTicketCreated: vi.fn(async () => undefined),
      notifyStaffReply: vi.fn(async () => undefined),
    } as unknown as SupportEmailNotifierService;

    const wsDispatcher = {
      emitToRoom: vi.fn(),
      emitToRooms: vi.fn(),
      emitToUser: vi.fn(),
      emitToUsers: vi.fn(),
      emitToPermission: vi.fn(),
    } satisfies IWebSocketDispatcher;

    const service = new SupportTicketService(
      repo,
      contacts,
      emailNotifier,
      wsDispatcher,
    );
    return { repo, contacts, emailNotifier, wsDispatcher, service };
  }

  it('emits TICKET_CREATED + COUNTS_CHANGED and sends confirmation email on createCustomerTicket', async () => {
    const { repo, emailNotifier, wsDispatcher, service } = buildDeps();
    const created = makeTicket();
    repo.create.mockResolvedValue(created);

    await service.createCustomerTicket('cust-1', {
      subject: 'Đơn giao thiếu sản phẩm',
      description: 'Thiếu 1 sản phẩm',
      attachments: ['https://cdn.example.com/1.webp'],
    });

    expect(wsDispatcher.emitToPermission).toHaveBeenCalledWith(
      Permission.SUPPORT_READ,
      SupportWsEvent.TICKET_CREATED,
      { ticketId: 'tkt_1', ticketCode: 'TK-ABC123' },
    );
    expect(wsDispatcher.emitToPermission).toHaveBeenCalledWith(
      Permission.SUPPORT_READ,
      SupportWsEvent.COUNTS_CHANGED,
      { reason: 'CREATED' },
    );
    expect(emailNotifier.notifyTicketCreated).toHaveBeenCalledWith(
      expect.objectContaining({
        toEmail: 'khach@example.com',
        ticketId: 'tkt_1',
        ticketCode: 'TK-ABC123',
      }),
    );
  });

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

  it('sends email notification and emits WS to customer+staff when public staff reply succeeds', async () => {
    const { repo, emailNotifier, wsDispatcher, service } = buildDeps();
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
    expect(wsDispatcher.emitToRooms).toHaveBeenCalledWith(
      [WsRoom.user('cust-1'), WsRoom.permission(Permission.SUPPORT_READ)],
      SupportWsEvent.MESSAGE_NEW,
      expect.objectContaining({
        ticketId: 'tkt_1',
        version: 2,
        status: SupportTicketStatus.WAITING_CUSTOMER,
      }),
    );
    expect(emailNotifier.notifyStaffReply).toHaveBeenCalledTimes(1);
    expect(emailNotifier.notifyStaffReply).toHaveBeenCalledWith(
      expect.objectContaining({
        toEmail: 'khach@example.com',
        ticketId: 'tkt_1',
        ticketCode: 'TK-ABC123',
        staffName: 'CSKH 1',
      }),
    );
  });

  it('emits internal note ONLY to SUPPORT_READ staff, never to customer and never sends email', async () => {
    const { repo, emailNotifier, wsDispatcher, service } = buildDeps();
    const initial = makeTicket({ status: SupportTicketStatus.IN_PROGRESS });
    const updated = makeTicket({
      status: SupportTicketStatus.IN_PROGRESS,
      version: 2,
    });
    repo.findById.mockResolvedValue(initial);
    repo.appendStaffReplyAtomic.mockResolvedValue({
      outcome: StaffReplyOutcome.REPLIED,
      ticket: updated,
    });

    await service.replyAsStaff('staff-1', 'tkt_1', {
      body: 'Ghi chú nội bộ: đã check kho',
      isInternal: true,
    });

    expect(repo.appendStaffReplyAtomic).toHaveBeenCalledWith(
      expect.objectContaining({
        nextStatus: SupportTicketStatus.IN_PROGRESS,
        isInternal: true,
      }),
    );
    expect(wsDispatcher.emitToRooms).not.toHaveBeenCalled();
    expect(wsDispatcher.emitToUser).not.toHaveBeenCalled();
    expect(wsDispatcher.emitToPermission).toHaveBeenCalledWith(
      Permission.SUPPORT_READ,
      SupportWsEvent.MESSAGE_NEW,
      expect.objectContaining({
        ticketId: 'tkt_1',
        message: expect.objectContaining({ isInternal: true }),
      }),
    );
    expect(emailNotifier.notifyStaffReply).not.toHaveBeenCalled();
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
