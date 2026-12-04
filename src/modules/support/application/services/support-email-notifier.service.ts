import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  EMAIL_DISPATCHER,
  renderEmail,
  type IEmailDispatcher,
} from '@/core/index.js';

export interface SupportTicketCreatedEmailInput {
  toEmail: string;
  customerName: string;
  ticketId: string;
  ticketCode: string;
  subject: string;
}

export interface SupportReplyEmailInput {
  toEmail: string;
  customerName: string;
  ticketId: string;
  ticketCode: string;
  subject: string;
  staffName: string;
  replyBody: string;
}

/**
 * Gửi email thông báo cho khách khi tạo phiếu hỗ trợ hoặc khi CSKH phản hồi.
 * Tái sử dụng hoàn toàn `EMAIL_DISPATCHER` + `renderEmail` từ `@/core`.
 * Fail-open: lỗi hàng đợi email chỉ log warning, không ảnh hưởng dữ liệu DB đã commit.
 */
@Injectable()
export class SupportEmailNotifierService {
  private readonly logger = new Logger(SupportEmailNotifierService.name);

  constructor(
    @Optional()
    @Inject(EMAIL_DISPATCHER)
    private readonly emailDispatcher: IEmailDispatcher | undefined,
    private readonly config: ConfigService,
  ) {}

  private buildTicketUrl(ticketId: string): string | undefined {
    const base =
      this.config.get<string>('STOREFRONT_URL')?.trim() ||
      this.config.get<string>('OAUTH_FRONTEND_URL')?.trim();
    if (!base) return undefined;
    return `${base.replace(/\/+$/, '')}/account/support/${encodeURIComponent(ticketId)}`;
  }

  async notifyTicketCreated(
    input: SupportTicketCreatedEmailInput,
  ): Promise<void> {
    if (!this.emailDispatcher || !input.toEmail) return;

    const appName = this.config.get<string>('APP_NAME') || 'Ecommerce Platform';
    const ticketUrl = this.buildTicketUrl(input.ticketId);

    const rendered = renderEmail({
      appName,
      heading: `Đã tiếp nhận phiếu hỗ trợ #${input.ticketCode}`,
      paragraphs: [
        `Xin chào ${input.customerName},`,
        `Chúng tôi đã tiếp nhận yêu cầu "${input.subject}" của bạn với mã phiếu #${input.ticketCode}.`,
        'Đội ngũ CSKH sẽ kiểm tra và phản hồi bạn trong thời gian sớm nhất.',
      ],
      ...(ticketUrl
        ? {
            action: {
              label: 'Theo dõi phiếu hỗ trợ',
              url: ticketUrl,
            },
          }
        : {}),
      afterParagraphs: [
        'Bạn có thể truy cập mục Tài khoản → Yêu cầu hỗ trợ để theo dõi tiến trình xử lý và bổ sung thông tin.',
      ],
      reason: `Bạn nhận được email này vì bạn đã tạo phiếu hỗ trợ #${input.ticketCode} trên ${appName}.`,
    });

    try {
      await this.emailDispatcher.dispatch({
        to: input.toEmail,
        subject: `[${appName}] Đã tiếp nhận phiếu hỗ trợ #${input.ticketCode}: ${input.subject}`,
        html: rendered.html,
        text: rendered.text,
      });
    } catch (error) {
      this.logger.warn(
        `Failed to enqueue support created email for #${input.ticketCode}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async notifyStaffReply(input: SupportReplyEmailInput): Promise<void> {
    if (!this.emailDispatcher || !input.toEmail) return;

    const appName = this.config.get<string>('APP_NAME') || 'Ecommerce Platform';
    const ticketUrl = this.buildTicketUrl(input.ticketId);
    const snippet =
      input.replyBody.length > 600
        ? `${input.replyBody.slice(0, 600)}…`
        : input.replyBody;

    const rendered = renderEmail({
      appName,
      heading: `Phản hồi cho phiếu hỗ trợ #${input.ticketCode}`,
      paragraphs: [
        `Xin chào ${input.customerName},`,
        `Nhân viên CSKH (${input.staffName}) vừa phản hồi yêu cầu "${input.subject}" của bạn:`,
        snippet,
      ],
      ...(ticketUrl
        ? {
            action: {
              label: 'Xem chi tiết & phản hồi',
              url: ticketUrl,
            },
          }
        : {}),
      afterParagraphs: [
        'Bạn có thể đăng nhập vào mục Tài khoản → Yêu cầu hỗ trợ để xem toàn bộ lịch sử và phản hồi thêm nếu cần.',
      ],
      reason: `Bạn nhận được email này vì bạn đã tạo phiếu hỗ trợ #${input.ticketCode} trên ${appName}.`,
    });

    try {
      await this.emailDispatcher.dispatch({
        to: input.toEmail,
        subject: `[${appName}] Phản hồi phiếu hỗ trợ #${input.ticketCode}: ${input.subject}`,
        html: rendered.html,
        text: rendered.text,
      });
    } catch (error) {
      this.logger.warn(
        `Failed to enqueue support reply email for #${input.ticketCode}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
