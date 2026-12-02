import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';
import type { ICurrentUser, ValidatedImageFile } from '@/core/index.js';
import type { AiChatSessionService } from '../../application/services/ai-chat-session.service.js';
import type { AiChatService } from '../../application/services/ai-chat.service.js';
import type { AiImageUploadService } from '../../application/services/ai-image-upload.service.js';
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
    reconnectGuestStream: ReturnType<typeof vi.fn>;
    streamCustomerChat: ReturnType<typeof vi.fn>;
    approveCustomerAction: ReturnType<typeof vi.fn>;
    stopCustomerTurn: ReturnType<typeof vi.fn>;
    reconnectCustomerStream: ReturnType<typeof vi.fn>;
    getCustomerHistory: ReturnType<typeof vi.fn>;
    streamOpsChat: ReturnType<typeof vi.fn>;
    streamAllOpsChat: ReturnType<typeof vi.fn>;
    approveOpsAction: ReturnType<typeof vi.fn>;
    stopOpsTurn: ReturnType<typeof vi.fn>;
    reconnectOpsStream: ReturnType<typeof vi.fn>;
    getOpsHistory: ReturnType<typeof vi.fn>;
  };
  let aiImageUploadService: { uploadChatImage: ReturnType<typeof vi.fn> };
  let aiChatSessionService: {
    listCustomerSessions: ReturnType<typeof vi.fn>;
    archiveCustomerSession: ReturnType<typeof vi.fn>;
    listOpsSessions: ReturnType<typeof vi.fn>;
    archiveOpsSession: ReturnType<typeof vi.fn>;
  };
  let controller: AiChatController;
  let res: Response;

  beforeEach(() => {
    aiImageUploadService = {
      uploadChatImage: vi.fn().mockResolvedValue({
        url: 'https://cdn.example.com/ai-chat/img.png',
        mimeType: 'image/png',
        sizeBytes: 1200,
      }),
    };
    aiChatSessionService = {
      listCustomerSessions: vi.fn().mockResolvedValue({
        data: [],
        meta: {
          page: 1,
          limit: 20,
          total: 0,
          totalPages: 1,
          hasMore: false,
          totalCapped: false,
        },
      }),
      archiveCustomerSession: vi.fn().mockResolvedValue(undefined),
      listOpsSessions: vi.fn().mockResolvedValue({
        data: [],
        meta: {
          page: 1,
          limit: 20,
          total: 0,
          totalPages: 1,
          hasMore: false,
          totalCapped: false,
        },
      }),
      archiveOpsSession: vi.fn().mockResolvedValue(undefined),
    };
    aiChatService = {
      streamGuestChat: vi.fn().mockResolvedValue(undefined),
      stopGuestTurn: vi.fn().mockResolvedValue({
        stopped: true,
        sessionId: 's1',
        messageId: 'm1',
      }),
      reconnectGuestStream: vi.fn().mockResolvedValue(undefined),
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
      reconnectOpsStream: vi.fn().mockResolvedValue(undefined),
      getOpsHistory: vi.fn().mockResolvedValue({ messages: [] }),
    };
    controller = new AiChatController(
      aiChatService as unknown as AiChatService,
      aiImageUploadService as unknown as AiImageUploadService,
      aiChatSessionService as unknown as AiChatSessionService,
    );
    res = {} as Response;
  });

  it('delegates guestChat, guestStop, and guestReconnectStream with isolated guest owner key', async () => {
    const guestReq = {
      headers: { 'x-guest-id': 'guest_client_12345678' },
      ip: '10.0.0.5',
    } as unknown as Request;
    const chatDto = { prompt: 'Có áo khoác nào không?' };
    await controller.guestChat(guestReq, chatDto, res);
    expect(aiChatService.streamGuestChat).toHaveBeenCalledWith(
      chatDto,
      res,
      'guest:guest_client_12345678',
    );

    const stopDto = { sessionId: 'sess-g1', messageId: 'msg-g1' };
    const stopped = await controller.guestStop(guestReq, stopDto);
    expect(aiChatService.stopGuestTurn).toHaveBeenCalledWith(
      stopDto,
      'guest:guest_client_12345678',
    );
    expect(stopped.stopped).toBe(true);

    const fallbackReq = {
      headers: {},
      ip: '203.0.113.9',
    } as unknown as Request;
    await controller.guestReconnectStream(
      fallbackReq,
      { sessionId: 'sess-g1', messageId: 'msg-g1' },
      res,
    );
    expect(aiChatService.reconnectGuestStream).toHaveBeenCalledWith(
      { sessionId: 'sess-g1', messageId: 'msg-g1' },
      res,
      'guest:ip:203.0.113.9',
    );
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

    await controller.opsReconnectStream(
      ADMIN_USER,
      { sessionId: 'ops-sess', messageId: 'm-ops' },
      res,
    );
    expect(aiChatService.reconnectOpsStream).toHaveBeenCalledWith(
      'staff-1',
      { sessionId: 'ops-sess', messageId: 'm-ops' },
      res,
    );

    const opsHist = await controller.opsHistory(ADMIN_USER, {
      sessionId: 'ops-sess',
      limit: 30,
    });
    expect(aiChatService.getOpsHistory).toHaveBeenCalledWith('staff-1', {
      sessionId: 'ops-sess',
      limit: 30,
    });
    expect(opsHist).toEqual({ messages: [] });

    const validatedImg = {
      buffer: Buffer.from([1, 2]),
      type: 'png',
      mime: 'image/png',
      sizeBytes: 1200,
      sizeKb: 1.17,
      sizeMb: 0,
      dimensions: null,
    } as ValidatedImageFile;
    await controller.uploadCustomerImage(USER, validatedImg);
    expect(aiImageUploadService.uploadChatImage).toHaveBeenCalledWith(
      'customer-user-123',
      validatedImg,
    );
    await controller.uploadAdminImage(ADMIN_USER, validatedImg);
    expect(aiImageUploadService.uploadChatImage).toHaveBeenCalledWith(
      'admin-staff-1',
      validatedImg,
    );
  });

  it('delegates customer and admin session list & archive routes', async () => {
    await controller.listCustomerSessions(USER, { page: 1, limit: 20 });
    expect(aiChatSessionService.listCustomerSessions).toHaveBeenCalledWith(
      'user-123',
      { page: 1, limit: 20 },
    );

    await controller.archiveCustomerSession(USER, { sessionId: 'sess-c1' });
    expect(aiChatSessionService.archiveCustomerSession).toHaveBeenCalledWith(
      'user-123',
      'sess-c1',
    );

    await controller.listOpsSessions(ADMIN_USER, {
      domain: 'ops-orders',
      page: 1,
      limit: 10,
    });
    expect(aiChatSessionService.listOpsSessions).toHaveBeenCalledWith(
      'staff-1',
      { domain: 'ops-orders', page: 1, limit: 10 },
    );

    await controller.archiveOpsSession(ADMIN_USER, { sessionId: 'ops-sess' });
    expect(aiChatSessionService.archiveOpsSession).toHaveBeenCalledWith(
      'staff-1',
      'ops-sess',
    );
  });
});
