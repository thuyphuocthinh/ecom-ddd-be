import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { IEmailDispatcher } from '@/core/index.js';
import { SupportEmailNotifierService } from './support-email-notifier.service.js';

function createNotifier(env: Record<string, string | undefined>) {
  const dispatch = vi.fn().mockResolvedValue(undefined);
  const emailDispatcher = { dispatch } as unknown as IEmailDispatcher;
  const config = {
    get: vi.fn((key: string) => env[key]),
  } as unknown as ConfigService;

  return {
    notifier: new SupportEmailNotifierService(emailDispatcher, config),
    dispatch,
  };
}

describe('SupportEmailNotifierService', () => {
  it('renders CTA link in confirmation & reply emails using STOREFRONT_URL', async () => {
    const { notifier, dispatch } = createNotifier({
      APP_NAME: 'Ecom Shop',
      STOREFRONT_URL: 'https://shop.ecom.vn///',
    });

    await notifier.notifyTicketCreated({
      toEmail: 'khach@example.com',
      customerName: 'Nguyễn Văn A',
      ticketId: 'tkt_101',
      ticketCode: 'TK-101',
      subject: 'Hỏi về đơn hàng',
    });

    expect(dispatch).toHaveBeenCalledTimes(1);
    const createdMail = dispatch.mock.calls[0][0];
    expect(createdMail.html).toContain(
      'href="https://shop.ecom.vn/account/support/tkt_101"',
    );
    expect(createdMail.html).toContain('Theo dõi phiếu hỗ trợ');
    expect(createdMail.text).toContain(
      'Theo dõi phiếu hỗ trợ: https://shop.ecom.vn/account/support/tkt_101',
    );

    await notifier.notifyStaffReply({
      toEmail: 'khach@example.com',
      customerName: 'Nguyễn Văn A',
      ticketId: 'tkt_101',
      ticketCode: 'TK-101',
      subject: 'Hỏi về đơn hàng',
      staffName: 'CSKH 1',
      replyBody: 'Shop đã kiểm tra đơn cho bạn rồi ạ.',
    });

    expect(dispatch).toHaveBeenCalledTimes(2);
    const replyMail = dispatch.mock.calls[1][0];
    expect(replyMail.html).toContain(
      'href="https://shop.ecom.vn/account/support/tkt_101"',
    );
    expect(replyMail.html).toContain('Xem chi tiết &amp; phản hồi');
  });

  it('falls back to OAUTH_FRONTEND_URL when STOREFRONT_URL is omitted', async () => {
    const { notifier, dispatch } = createNotifier({
      OAUTH_FRONTEND_URL: 'http://localhost:3000/',
    });

    await notifier.notifyTicketCreated({
      toEmail: 'khach@example.com',
      customerName: 'Nguyễn Văn A',
      ticketId: 'tkt_202',
      ticketCode: 'TK-202',
      subject: 'Đổi size áo',
    });

    expect(dispatch).toHaveBeenCalledTimes(1);
    const mail = dispatch.mock.calls[0][0];
    expect(mail.html).toContain(
      'href="http://localhost:3000/account/support/tkt_202"',
    );
    expect(mail.html).toContain('Theo dõi phiếu hỗ trợ');
  });

  it('omits CTA button cleanly when neither URL env var is configured', async () => {
    const { notifier, dispatch } = createNotifier({});

    await notifier.notifyTicketCreated({
      toEmail: 'khach@example.com',
      customerName: 'Nguyễn Văn A',
      ticketId: 'tkt_303',
      ticketCode: 'TK-303',
      subject: 'Thiếu URL',
    });

    expect(dispatch).toHaveBeenCalledTimes(1);
    const mail = dispatch.mock.calls[0][0];
    expect(mail.html).not.toContain('Theo dõi phiếu hỗ trợ');
  });
});
