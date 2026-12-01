import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { PassThrough } from 'node:stream';
import { AiAssistantErrorCodes } from '@/core/index.js';
import { AgentProxyService } from './agent-proxy.service.js';

function createConfig(
  values: Record<string, string | undefined>,
): ConfigService {
  return {
    get: vi.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

function createExpressStreamMock() {
  const stream = new PassThrough();
  const headers = new Map<string, string>();
  let statusCode = 200;
  let chunks = '';
  stream.on('data', (chunk) => {
    chunks += Buffer.from(chunk).toString('utf8');
  });

  const res = Object.assign(stream, {
    status: vi.fn((code: number) => {
      statusCode = code;
      return res;
    }),
    setHeader: vi.fn((name: string, val: string) => {
      headers.set(name.toLowerCase(), val);
    }),
    getHeader: vi.fn((name: string) => headers.get(name.toLowerCase())),
    flushHeaders: vi.fn(),
  }) as unknown as Response;

  return {
    res,
    headers,
    getStatus: () => statusCode,
    getBody: () => chunks,
  };
}

describe('AgentProxyService', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('throws AI-001 NOT_CONFIGURED when AGENT_CORE_BASE_URL is missing', async () => {
    const service = new AgentProxyService(createConfig({}));
    const { res } = createExpressStreamMock();

    await expect(
      service.streamChat({ prompt: 'hi' }, 'del-token', res),
    ).rejects.toMatchObject({
      code: AiAssistantErrorCodes.NOT_CONFIGURED.code,
    });
  });

  it('throws AI-002 UPSTREAM_UNAVAILABLE when fetch rejects', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const service = new AgentProxyService(
      createConfig({ AGENT_CORE_BASE_URL: 'http://agent-core:3001/' }),
    );
    const { res } = createExpressStreamMock();

    await expect(
      service.streamChat({ prompt: 'hi' }, 'del-token', res),
    ).rejects.toMatchObject({
      code: AiAssistantErrorCodes.UPSTREAM_UNAVAILABLE.code,
      status: AiAssistantErrorCodes.UPSTREAM_UNAVAILABLE.status,
    });
  });

  it('throws AI-003 UPSTREAM_ERROR with upstream details on non-2xx upstream response', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new globalThis.Response(JSON.stringify({ message: 'Bad prompt' }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const service = new AgentProxyService(
      createConfig({ AGENT_CORE_BASE_URL: 'http://agent-core:3001' }),
    );

    await expect(
      service.getHistory({ sessionId: 's1' }, 'del-token'),
    ).rejects.toMatchObject({
      code: AiAssistantErrorCodes.UPSTREAM_ERROR.code,
      details: {
        upstreamStatus: 400,
        upstreamBody: { message: 'Bad prompt' },
      },
    });
  });

  it('forwards API key, delegation token, and pipes SSE stream with no-buffering headers', async () => {
    const ssePayload =
      'data: {"type":"text-delta","delta":"Xin chao"}\n\ndata: [DONE]\n\n';
    const bodyStream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(ssePayload));
        controller.close();
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new globalThis.Response(bodyStream, {
        status: 200,
        headers: {
          'content-type': 'text/event-stream; charset=utf-8',
          'x-vercel-ai-ui-message-stream': 'v1',
          'x-playground-session': 'sess-123',
        },
      }),
    );
    globalThis.fetch = fetchMock;

    const service = new AgentProxyService(
      createConfig({
        AGENT_CORE_BASE_URL: 'http://agent-core:3001/',
        AGENT_INTERNAL_API_KEY: 'internal-secret',
      }),
    );
    const io = createExpressStreamMock();

    await service.streamApprove(
      { sessionId: 'sess-123', messageId: 'm1', action: 'approve' },
      'fresh-delegation-jwt',
      io.res,
    );

    expect(fetchMock).toHaveBeenCalledWith(
      'http://agent-core:3001/api/approve',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'X-Internal-Api-Key': 'internal-secret',
          Authorization: 'Bearer fresh-delegation-jwt',
          'Content-Type': 'application/json',
        }),
      }),
    );
    expect(io.getStatus()).toBe(200);
    expect(io.headers.get('x-accel-buffering')).toBe('no');
    expect(io.headers.get('x-vercel-ai-ui-message-stream')).toBe('v1');
    expect(io.headers.get('x-playground-session')).toBe('sess-123');
    expect(io.getBody()).toBe(ssePayload);
  });

  it('omits Authorization header when guest chat has no delegation token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new globalThis.Response(
        JSON.stringify({ statusCode: 200, data: { turns: [] } }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        },
      ),
    );
    globalThis.fetch = fetchMock;

    const service = new AgentProxyService(
      createConfig({ AGENT_CORE_BASE_URL: 'http://agent-core:3001' }),
    );
    const data = await service.getHistory({ sessionId: 'guest-1' });

    expect(data).toEqual({ turns: [] });
    const [, init] = fetchMock.mock.calls[0] as [
      string,
      { headers: Record<string, string> },
    ];
    expect(init.headers['Authorization']).toBeUndefined();
  });

  it('invokes onSessionId with x-playground-session before flushing headers and compacts undefined body fields', async () => {
    const callOrder: string[] = [];
    const bodyStream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new globalThis.Response(bodyStream, {
        status: 200,
        headers: {
          'x-playground-session': 'new-sess-uuid',
        },
      }),
    );
    globalThis.fetch = fetchMock;

    const service = new AgentProxyService(
      createConfig({ AGENT_CORE_BASE_URL: 'http://agent-core:3001' }),
    );
    const io = createExpressStreamMock();
    (io.res.flushHeaders as ReturnType<typeof vi.fn>).mockImplementation(() => {
      callOrder.push('flushHeaders');
    });

    await service.streamChat(
      { prompt: 'Hello', sessionId: undefined, channelType: 'web' },
      'tok',
      io.res,
      async (sid) => {
        callOrder.push(`onSessionId:${sid}`);
      },
    );

    expect(callOrder).toEqual(['onSessionId:new-sess-uuid', 'flushHeaders']);
    const [, init] = fetchMock.mock.calls[0] as [string, { body: string }];
    expect(JSON.parse(init.body)).toEqual({
      prompt: 'Hello',
      channelType: 'web',
    });
  });

  it('forwards stopTurn to /api/stop with optional delegationToken and throws AI-003 on error', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new globalThis.Response(
          JSON.stringify({
            statusCode: 200,
            message: 'Success',
            data: {
              stopped: true,
              sessionId: 's-1',
              messageId: 'm-1',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new globalThis.Response(JSON.stringify({ message: 'Not found' }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        }),
      );
    globalThis.fetch = fetchMock;

    const service = new AgentProxyService(
      createConfig({
        AGENT_CORE_BASE_URL: 'http://agent-core:3001',
        AGENT_INTERNAL_API_KEY: 'internal-secret',
      }),
    );

    const result = await service.stopTurn(
      { sessionId: 's-1', messageId: 'm-1' },
      'del-jwt',
    );
    expect(result).toEqual({
      stopped: true,
      sessionId: 's-1',
      messageId: 'm-1',
    });

    const [url, init] = fetchMock.mock.calls[0] as [
      string,
      { method: string; headers: Record<string, string>; body: string },
    ];
    expect(url).toBe('http://agent-core:3001/api/stop');
    expect(init.method).toBe('POST');
    expect(init.headers['X-Internal-Api-Key']).toBe('internal-secret');
    expect(init.headers['Authorization']).toBe('Bearer del-jwt');
    expect(JSON.parse(init.body)).toEqual({
      sessionId: 's-1',
      messageId: 'm-1',
    });

    await expect(
      service.stopTurn({ sessionId: 's-1', messageId: 'missing' }),
    ).rejects.toMatchObject({
      code: AiAssistantErrorCodes.UPSTREAM_ERROR.code,
      details: { upstreamStatus: 404 },
    });
  });
});
