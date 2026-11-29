import { Logger } from '@nestjs/common';
import type { CommandBus } from '@nestjs/cqrs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplyPaymentResultCommand } from './application/commands/apply-payment-result.command.js';
import { ApplyResult } from './application/commands/apply-payment-result.handler.js';
import { PaymentWebhookService } from './application/webhook/payment-webhook.service.js';
import {
  InvalidWebhookSignature,
  WebhookReplyKind,
  InvalidWebhookPayload,
  type IPaymentGateway,
  type WebhookNotice,
  type WebhookReply,
  type WebhookRequest,
} from './domain/index.js';

// 1. Helper tạo dữ liệu mẫu gọn gàng, tái sử dụng được
const makeRequest = (): WebhookRequest => ({
  rawBody: Buffer.from('{"event":"paid"}'),
  headers: { 'x-signature': 'sig' },
  query: {},
});

const makeNotice = (overrides: Partial<WebhookNotice> = {}): WebhookNotice => ({
  eventId: 'evt-1',
  providerRef: 'ref-1',
  status: 'PAID',
  amount: 150_000,
  occurredAt: new Date('2026-11-29T00:00:00.000Z'),
  ...overrides,
});

// 2. Factory tạo SUT + mocks mới tinh cho từng test case
function createSut() {
  const gateway = {
    name: 'payos',
    verifyWebhook: vi.fn<IPaymentGateway['verifyWebhook']>(),
    webhookReply: vi.fn<IPaymentGateway['webhookReply']>(
      (kind): WebhookReply => ({ httpStatus: 200, body: { kind } }),
    ),
  };

  const commandBus = {
    execute: vi.fn<CommandBus['execute']>(),
  };

  const service = new PaymentWebhookService(
    gateway as unknown as IPaymentGateway,
    commandBus as unknown as CommandBus,
  );

  return { service, gateway, commandBus };
}

describe('PaymentWebhookService', () => {
  beforeEach(() => {
    // Tắt log warn/error trong lúc chạy test để console sạch
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gửi ApplyPaymentResultCommand và trả RECEIVED khi webhook hợp lệ', async () => {
    // Arrange
    const { service, gateway, commandBus } = createSut();
    const request = makeRequest();
    const notice = makeNotice();
    gateway.verifyWebhook.mockReturnValue(notice);
    commandBus.execute.mockResolvedValue(ApplyResult.APPLIED);

    // Act
    const reply = await service.handle(request);

    // Assert
    expect(gateway.verifyWebhook).toHaveBeenCalledWith(request);
    expect(commandBus.execute).toHaveBeenCalledWith(
      new ApplyPaymentResultCommand(
        'payos',
        notice.providerRef,
        notice.status,
        notice.amount,
        notice.eventId,
      ),
    );
    expect(gateway.webhookReply).toHaveBeenCalledWith(
      WebhookReplyKind.RECEIVED,
    );
    expect(reply).toEqual({
      httpStatus: 200,
      body: { kind: WebhookReplyKind.RECEIVED },
    });
  });

  it('trả INVALID_SIGNATURE và không dispatch command khi sai chữ ký', async () => {
    // Arrange
    const { service, gateway, commandBus } = createSut();
    gateway.verifyWebhook.mockImplementation(() => {
      throw new InvalidWebhookSignature('bad hmac');
    });

    // Act
    const reply = await service.handle(makeRequest());

    // Assert
    expect(commandBus.execute).not.toHaveBeenCalled();
    expect(gateway.webhookReply).toHaveBeenCalledWith(
      WebhookReplyKind.INVALID_SIGNATURE,
    );
    expect(reply.body).toEqual({ kind: WebhookReplyKind.INVALID_SIGNATURE });
  });

  it('trả ERROR để gateway retry khi ApplyResult là UNKNOWN_PAYMENT', async () => {
    // Arrange
    const { service, gateway, commandBus } = createSut();
    gateway.verifyWebhook.mockReturnValue(makeNotice());
    commandBus.execute.mockResolvedValue(ApplyResult.UNKNOWN_PAYMENT);

    // Act
    await service.handle(makeRequest());

    // Assert
    expect(gateway.webhookReply).toHaveBeenCalledWith(WebhookReplyKind.ERROR);
  });

  it('trả BAD_REQUEST khi nhận invalid webhook payload', async () => {
    // Arrange
    const { service, gateway, commandBus } = createSut();
    gateway.verifyWebhook.mockImplementation(() => {
      throw new InvalidWebhookPayload('bad payload');
    });

    // Act
    const reply = await service.handle(makeRequest());

    // Assert
    expect(commandBus.execute).not.toHaveBeenCalled();
    expect(gateway.webhookReply).toHaveBeenCalledWith(
      WebhookReplyKind.BAD_REQUEST,
    );
    expect(reply.body).toEqual({ kind: WebhookReplyKind.BAD_REQUEST });
  });

  it('trả ERROR khi commandBus.execute bị reject', async () => {
    // Arrange
    const { service, gateway, commandBus } = createSut();
    gateway.verifyWebhook.mockReturnValue(makeNotice());
    commandBus.execute.mockRejectedValue(new Error('Something went wrong'));

    // Act
    await service.handle(makeRequest());

    // Assert
    expect(gateway.webhookReply).toHaveBeenCalledWith(WebhookReplyKind.ERROR);
  });

  describe('isConfigured', () => {
    it('trả về true khi provider khớp với gateway đang cấu hình', () => {
      // Arrange
      const { service } = createSut();

      // Act
      const result = service.isConfigured('payos');

      // Assert
      expect(result).toBe(true);
    });

    it('trả về false khi provider khác với gateway đang cấu hình', () => {
      // Arrange
      const { service } = createSut();

      // Act
      const result = service.isConfigured('vnpay');

      // Assert
      expect(result).toBe(false);
    });
  });
});
