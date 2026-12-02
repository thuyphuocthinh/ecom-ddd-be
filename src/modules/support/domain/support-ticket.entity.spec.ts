import { describe, expect, it } from 'vitest';
import {
  AiTranscriptRole,
  buildAiHandoverSummary,
  buildSupportTicketCode,
  canTransitionSupportStatus,
  SupportDomainException,
  SupportSenderType,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketMessage,
  SupportTicketPriority,
  SupportTicketStatus,
} from './index.js';

function makeTicket(
  status: SupportTicketStatus,
  assignedToId: string | null = null,
) {
  return SupportTicket.restore({
    id: 'tkt_1',
    ticketCode: 'TK-000001',
    userId: 'user-1',
    orderId: null,
    aiSessionId: null,
    subject: 'Thiếu sản phẩm trong đơn',
    category: SupportTicketCategory.ORDER_ISSUE,
    priority: SupportTicketPriority.NORMAL,
    status,
    version: 1,
    aiHandoverSummary: null,
    assignedToId,
    lastRepliedAt: null,
    resolvedAt: null,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    customer: { id: 'user-1', displayName: 'Khách A', email: 'a@example.com' },
    assignedTo: assignedToId
      ? { id: assignedToId, displayName: 'CSKH 1', email: 'cskh1@ecom.local' }
      : null,
    messageCount: 1,
    messages: [],
  });
}

describe('SupportTicket domain', () => {
  it('generates stable readable ticket code from snowflake id', () => {
    const code = buildSupportTicketCode('123456789012345678');
    expect(code).toMatch(/^TK-[A-Z0-9]{6}$/);
  });

  it('builds handover summary from transcript or manual summary', () => {
    expect(
      buildAiHandoverSummary({ manualSummary: '  Tóm tắt thủ công  ' }),
    ).toBe('Tóm tắt thủ công');
    const summary = buildAiHandoverSummary({
      transcript: [
        { role: AiTranscriptRole.USER, content: 'Đơn tôi bị thiếu 1 áo' },
        {
          role: AiTranscriptRole.ASSISTANT,
          content: 'Mình sẽ chuyển CSKH hỗ trợ',
        },
      ],
    });
    expect(summary).toBe(
      'Khách: Đơn tôi bị thiếu 1 áo\nAI: Mình sẽ chuyển CSKH hỗ trợ',
    );
  });

  it('enforces state machine transitions with CLOSED as terminal', () => {
    expect(
      canTransitionSupportStatus(
        SupportTicketStatus.OPEN,
        SupportTicketStatus.IN_PROGRESS,
      ),
    ).toBe(true);
    expect(
      canTransitionSupportStatus(
        SupportTicketStatus.RESOLVED,
        SupportTicketStatus.OPEN,
      ),
    ).toBe(true);
    expect(
      canTransitionSupportStatus(
        SupportTicketStatus.CLOSED,
        SupportTicketStatus.OPEN,
      ),
    ).toBe(false);
    expect(
      canTransitionSupportStatus(
        SupportTicketStatus.CLOSED,
        SupportTicketStatus.IN_PROGRESS,
      ),
    ).toBe(false);
  });

  it('reopens WAITING_CUSTOMER or RESOLVED tickets to OPEN when customer replies', () => {
    expect(
      makeTicket(
        SupportTicketStatus.WAITING_CUSTOMER,
      ).resolveNextStatusOnCustomerReply(),
    ).toBe(SupportTicketStatus.OPEN);
    expect(
      makeTicket(
        SupportTicketStatus.RESOLVED,
      ).resolveNextStatusOnCustomerReply(),
    ).toBe(SupportTicketStatus.OPEN);
    expect(
      makeTicket(
        SupportTicketStatus.IN_PROGRESS,
      ).resolveNextStatusOnCustomerReply(),
    ).toBe(SupportTicketStatus.IN_PROGRESS);
    expect(() =>
      makeTicket(SupportTicketStatus.CLOSED).resolveNextStatusOnCustomerReply(),
    ).toThrow(SupportDomainException);
  });

  it('prevents another staff member from replying to an already claimed ticket', () => {
    const claimed = makeTicket(SupportTicketStatus.IN_PROGRESS, 'staff-1');
    expect(() =>
      claimed.assertCanStaffReply(
        'staff-1',
        SupportTicketStatus.WAITING_CUSTOMER,
      ),
    ).not.toThrow();
    expect(() =>
      claimed.assertCanStaffReply(
        'staff-2',
        SupportTicketStatus.WAITING_CUSTOMER,
      ),
    ).toThrow(SupportDomainException);
  });

  it('validates ownership and non-empty message body', () => {
    const ticket = makeTicket(SupportTicketStatus.OPEN);
    expect(() => ticket.assertOwnedBy('user-1')).not.toThrow();
    expect(() => ticket.assertOwnedBy('user-2')).toThrow(
      SupportDomainException,
    );

    expect(() =>
      SupportTicketMessage.create({
        id: 'tmsg_1',
        senderType: SupportSenderType.CUSTOMER,
        senderId: 'user-1',
        senderName: 'Khách A',
        body: '   ',
      }),
    ).toThrow(SupportDomainException);
  });
});
