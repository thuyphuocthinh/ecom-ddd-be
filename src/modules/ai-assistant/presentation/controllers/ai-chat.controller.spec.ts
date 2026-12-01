import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Response } from 'express';
import type { ICurrentUser } from '@/core/index.js';
import type { AiChatService } from '../../application/services/ai-chat.service.js';
import { AiChatController } from './ai-chat.controller.js';

const USER: ICurrentUser = {
  id: 'user-123',
  email: 'user@example.com',
  role: 'CUSTOMER',
};

const ADMIN_USER: ICurrentUser = {
  id: 'staff-1',
  email: 'staff@example.com',
  role: 'STAFF',
};

describe('AiChatController (Presentation Delegation)', () => {
  let aiChatService: {
    streamGuestChat: ReturnType<typeof vi.fn>;
    stopGuestTurn: ReturnType<typeof vi.fn>;
    streamCustomerChat: ReturnType<typeof vi.fn>;
    approveCustomerAction: ReturnType<typeof vi.fn>;
    stopCustomerTurn: ReturnType<typeof vi.fn>;
    reconnectCustomerStream: ReturnType<typeof vi.fn>;
    getCustomerHistory: ReturnType<typeof vi.fn>;
    streamOpsChat: ReturnType<typeof vi.fn>;
    streamAllOpsChat: ReturnType<typeof vi.fn>;
    approveOpsAction: ReturnType<typeof vi.fn>;
    stopOpsTurn: ReturnType<typeof vi.fn>;
  };
  let controller: AiChatController;
  let res: Response;

  beforeEach(() => {
    aiChatService = {
      streamGuestChat: vi.fn().mockResolvedValue(undefined),
      stopGuestTurn: vi.fn().mockResolvedValue({
        stopped: true,
        sessionId: 's1',
        messageId: 'm1',
      }),
      streamCustomerChat: vi.fn().mockResolvedValue(undefined),
      approveCustomerAction: vi.fn().mockResolvedValue(undefined),
      stopCustomerTurn: vi.fn().mockResolvedValue({
        stopped: true,
        sessionId: 's1',
        messageId: 'm1',
      }),
      reconnectCustomerStream: vi.fn().mockResolvedValue(undefined),
      getCustomerHistory: vi.fn().mockResolvedValue({ messages: [] }),
      streamOpsChat: vi.fn().mockResolvedValue(undefined),
      streamAllOpsChat: vi.fn().mockResolvedValue(undefined),
      approveOpsAction: vi.fn().mockResolvedValue(undefined),
      stopOpsTurn: vi.fn().mockResolvedValue({
        stopped: true,
        sessionId: 's1',
        messageId: 'm1',
      }),
    };
    controller = new AiChatController(
      aiChatService as unknown as AiChatService,
    );
    res = {} as Response;
  });

  it('delegates guestChat and guestStop cleanly', async () => {
    const chatDto = { prompt: 'Có áo khoác nào không?' };
    await controller.guestChat(chatDto, res);
    expect(aiChatService.streamGuestChat).toHaveBeenCalledWith(chatDto, res);

    const stopDto = { sessionId: 'sess-g1', messageId: 'msg-g1' };
    const stopped = await controller.guestStop(stopDto);
    expect(aiChatService.stopGuestTurn).toHaveBeenCalledWith(stopDto);
    expect(stopped.stopped).toBe(true);
  });

  it('delegates customer endpoints with CurrentUser id', async () => {
    const chatDto = { prompt: 'Kiểm tra giỏ hàng', sessionId: 'sess-c1' };
    await controller.customerChat(USER, chatDto, res);
    expect(aiChatService.streamCustomerChat).toHaveBeenCalledWith(
      'user-123',
      chatDto,
      res,
    );

    const approveDto = {
      sessionId: 'sess-c1',
      messageId: 'm1',
      action: 'approve' as const,
    };
    await controller.customerApprove(USER, approveDto, res);
    expect(aiChatService.approveCustomerAction).toHaveBeenCalledWith(
      'user-123',
      approveDto,
      res,
    );

    const stopDto = { sessionId: 'sess-c1', messageId: 'm2' };
    await controller.customerStop(USER, stopDto);
    expect(aiChatService.stopCustomerTurn).toHaveBeenCalledWith(
      'user-123',
      stopDto,
    );

    await controller.reconnectStream(
      USER,
      { sessionId: 'sess-c1', messageId: 'm2' },
      res,
    );
    expect(aiChatService.reconnectCustomerStream).toHaveBeenCalledWith(
      'user-123',
      { sessionId: 'sess-c1', messageId: 'm2' },
      res,
    );

    const history = await controller.getHistory(USER, {
      sessionId: 'sess-c1',
      limit: 20,
    });
    expect(aiChatService.getCustomerHistory).toHaveBeenCalledWith('user-123', {
      sessionId: 'sess-c1',
      limit: 20,
    });
    expect(history).toEqual({ messages: [] });
  });

  it('delegates ops chat, approve, and stop endpoints with domain literal', async () => {
    const dto = { prompt: 'Thống kê hôm nay', sessionId: 'ops-sess' };

    await controller.opsOrdersChat(ADMIN_USER, dto, res);
    expect(aiChatService.streamOpsChat).toHaveBeenCalledWith(
      'ops-orders',
      'staff-1',
      dto,
      res,
    );

    await controller.opsInventoryChat(ADMIN_USER, dto, res);
    expect(aiChatService.streamOpsChat).toHaveBeenCalledWith(
      'ops-inventory',
      'staff-1',
      dto,
      res,
    );

    await controller.opsAnalyticsChat(ADMIN_USER, dto, res);
    expect(aiChatService.streamOpsChat).toHaveBeenCalledWith(
      'ops-analytics',
      'staff-1',
      dto,
      res,
    );

    const approveDto = {
      sessionId: 'ops-sess',
      messageId: 'm-ops',
      action: 'reject' as const,
    };
    await controller.opsApprove(ADMIN_USER, approveDto, res);
    expect(aiChatService.approveOpsAction).toHaveBeenCalledWith(
      'staff-1',
      approveDto,
      res,
    );

    const stopDto = { sessionId: 'ops-sess', messageId: 'm-ops' };
    await controller.opsStop(ADMIN_USER, stopDto);
    expect(aiChatService.stopOpsTurn).toHaveBeenCalledWith('staff-1', stopDto);

    await controller.opsAllChat(ADMIN_USER, dto, res);
    expect(aiChatService.streamAllOpsChat).toHaveBeenCalledWith(
      'staff-1',
      dto,
      res,
    );
  });
});
