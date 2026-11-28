import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';
import { AiAssistantErrorCodes } from '@/core/index.js';
import type { McpDomain } from '../../domain/types/ai-assistant.types.js';
import { CustomerMcpToolsRegistrar } from './customer-mcp-tools.registrar.js';
import { GuestMcpToolsRegistrar } from './guest-mcp-tools.registrar.js';
import { OpsMcpToolsRegistrar } from './ops-mcp-tools.registrar.js';
import { McpServerFactoryService } from './mcp-server-factory.service.js';

function createMockReqRes() {
  const req = {
    method: 'POST',
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
    },
    body: {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'test', version: '1.0.0' },
      },
    },
  } as unknown as Request;

  let statusCode = 200;
  let body = '';
  const headers = new Map<string, string>();
  const closeListeners: Array<() => void> = [];
  const res = {
    statusCode: 200,
    setHeader: vi.fn((k: string, v: string) => {
      headers.set(k.toLowerCase(), v);
    }),
    getHeader: vi.fn((k: string) => headers.get(k.toLowerCase())),
    writeHead: vi.fn((code: number) => {
      statusCode = code;
      res.statusCode = code;
      return res;
    }),
    write: vi.fn((chunk: string | Uint8Array) => {
      body += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString();
      return true;
    }),
    end: vi.fn((chunk?: string | Uint8Array) => {
      if (chunk) {
        body +=
          typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString();
      }
      closeListeners.forEach((fn) => fn());
    }),
    on: vi.fn((event: string, cb: () => void) => {
      if (event === 'close') closeListeners.push(cb);
      return res;
    }),
    flushHeaders: vi.fn(),
    getStatus: () => statusCode,
    getBody: () => body,
  } as unknown as Response & { getStatus: () => number; getBody: () => string };

  return { req, res };
}

describe('McpServerFactoryService', () => {
  let guestTools: { register: ReturnType<typeof vi.fn> };
  let customerTools: { register: ReturnType<typeof vi.fn> };
  let opsTools: {
    registerOrders: ReturnType<typeof vi.fn>;
    registerInventory: ReturnType<typeof vi.fn>;
    registerAnalytics: ReturnType<typeof vi.fn>;
  };
  let factory: McpServerFactoryService;

  beforeEach(() => {
    guestTools = { register: vi.fn() };
    customerTools = { register: vi.fn() };
    opsTools = {
      registerOrders: vi.fn(),
      registerInventory: vi.fn(),
      registerAnalytics: vi.fn(),
    };
    factory = new McpServerFactoryService(
      guestTools as unknown as GuestMcpToolsRegistrar,
      customerTools as unknown as CustomerMcpToolsRegistrar,
      opsTools as unknown as OpsMcpToolsRegistrar,
    );
  });

  it('dispatches guest initialize request to GuestMcpToolsRegistrar without userId', async () => {
    const { req, res } = createMockReqRes();
    await factory.handleStatelessRequest('guest', undefined, req, res);
    expect(guestTools.register).toHaveBeenCalledTimes(1);
    expect(customerTools.register).not.toHaveBeenCalled();
  });

  it('throws AI-005 when customer domain is requested without verified userId', async () => {
    const { req, res } = createMockReqRes();
    await expect(
      factory.handleStatelessRequest('customer', undefined, req, res),
    ).rejects.toMatchObject({
      code: AiAssistantErrorCodes.INVALID_DELEGATION_TOKEN.code,
    });
  });

  it('throws AI-007 for unsupported MCP domain', async () => {
    const { req, res } = createMockReqRes();
    await expect(
      factory.handleStatelessRequest(
        'unknown' as McpDomain,
        'user-1',
        req,
        res,
      ),
    ).rejects.toMatchObject({
      code: AiAssistantErrorCodes.UNSUPPORTED_MCP_DOMAIN.code,
      status: AiAssistantErrorCodes.UNSUPPORTED_MCP_DOMAIN.status,
    });
  });

  it('routes customer and ops domains to their exact tool registrars', async () => {
    const customerIo = createMockReqRes();
    await factory.handleStatelessRequest(
      'customer',
      'user-42',
      customerIo.req,
      customerIo.res,
    );
    expect(customerTools.register).toHaveBeenCalledWith(
      expect.anything(),
      'user-42',
    );

    const ordersIo = createMockReqRes();
    await factory.handleStatelessRequest(
      'ops-orders',
      'staff-1',
      ordersIo.req,
      ordersIo.res,
    );
    expect(opsTools.registerOrders).toHaveBeenCalledTimes(1);

    const invIo = createMockReqRes();
    await factory.handleStatelessRequest(
      'ops-inventory',
      'staff-1',
      invIo.req,
      invIo.res,
    );
    expect(opsTools.registerInventory).toHaveBeenCalledTimes(1);

    const analyticsIo = createMockReqRes();
    await factory.handleStatelessRequest(
      'ops-analytics',
      'staff-1',
      analyticsIo.req,
      analyticsIo.res,
    );
    expect(opsTools.registerAnalytics).toHaveBeenCalledTimes(1);
  });
});
