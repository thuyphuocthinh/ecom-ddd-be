import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { AiAssistantErrorCodes } from '@/core/index.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';
import type { UpstreamRuntimeContext } from '../../domain/types/ai-assistant.types.js';

const SSE_PASSTHROUGH_HEADERS = [
  'content-type',
  'x-vercel-ai-ui-message-stream',
  'x-playground-session',
] as const;

export interface UpstreamChatPayload {
  prompt: string;
  sessionId?: string;
  imageUrl?: string;
  imageBase64?: string;
  images?: string[];
  channelType?: string;
  sessionType?: string;
  allowedProviders?: readonly string[];
  runtimeContext?: UpstreamRuntimeContext;
  model?: string;
  enableCriticReflection?: boolean;
}

export interface UpstreamApprovePayload {
  sessionId: string;
  messageId: string;
  action: 'approve' | 'reject' | 'clarify';
  selectedCandidateId?: string;
  selectedProvider?: string;
  customAnswer?: string;
}

export interface UpstreamStopPayload {
  sessionId: string;
  messageId: string;
}

export interface StopTurnResult {
  stopped: boolean;
  sessionId: string;
  messageId: string;
}

@Injectable()
export class AgentProxyService {
  private readonly logger = new Logger(AgentProxyService.name);

  constructor(private readonly config: ConfigService) {}

  async streamChat(
    body: UpstreamChatPayload,
    delegationToken: string | undefined,
    res: Response,
    onSessionId?: (sessionId: string) => Promise<void> | void,
  ): Promise<void> {
    await this.pipeUpstreamSse('/api/chat', {
      method: 'POST',
      body: this.compactObject(body),
      delegationToken,
      res,
      onSessionId,
    });
  }

  async streamApprove(
    body: UpstreamApprovePayload,
    delegationToken: string,
    res: Response,
  ): Promise<void> {
    await this.pipeUpstreamSse('/api/approve', {
      method: 'POST',
      body: this.compactObject(body),
      delegationToken,
      res,
    });
  }

  async reconnectStream(
    query: Record<string, string>,
    delegationToken: string | undefined,
    res: Response,
  ): Promise<void> {
    const params = new URLSearchParams(query).toString();
    const path = params ? `/api/stream?${params}` : '/api/stream';
    await this.pipeUpstreamSse(path, {
      method: 'GET',
      delegationToken,
      res,
    });
  }

  async getHistory(
    query: Record<string, string>,
    delegationToken?: string,
  ): Promise<unknown> {
    const params = new URLSearchParams(query).toString();
    const path = params ? `/api/history?${params}` : '/api/history';
    const upstream = await this.fetchUpstream(path, {
      method: 'GET',
      delegationToken,
    });

    if (!upstream.ok) {
      throw await this.toDomainException(upstream);
    }
    const payload: unknown = await upstream.json();
    return this.unwrapEnvelope<unknown>(payload);
  }

  async stopTurn(
    body: UpstreamStopPayload,
    delegationToken?: string,
  ): Promise<StopTurnResult> {
    const upstream = await this.fetchUpstream('/api/stop', {
      method: 'POST',
      body: this.compactObject(body),
      delegationToken,
    });

    if (!upstream.ok) {
      throw await this.toDomainException(upstream);
    }
    const payload: unknown = await upstream.json();
    return this.unwrapEnvelope<StopTurnResult>(payload);
  }

  private unwrapEnvelope<T>(payload: unknown): T {
    if (
      payload &&
      typeof payload === 'object' &&
      'statusCode' in payload &&
      'data' in payload &&
      (payload as { data?: unknown }).data !== undefined
    ) {
      return (payload as { data: T }).data;
    }
    return payload as T;
  }

  private async pipeUpstreamSse(
    path: string,
    options: {
      method: 'GET' | 'POST';
      body?: Record<string, unknown>;
      delegationToken?: string;
      res: Response;
      onSessionId?: (sessionId: string) => Promise<void> | void;
    },
  ): Promise<void> {
    const { method, body, delegationToken, res, onSessionId } = options;
    const abortController = new AbortController();
    res.on('close', () => abortController.abort());

    const upstream = await this.fetchUpstream(path, {
      method,
      body,
      delegationToken,
      signal: abortController.signal,
    });

    if (!upstream.ok) {
      throw await this.toDomainException(upstream);
    }

    if (!upstream.body) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.UPSTREAM_ERROR,
        'AI service returned an empty stream',
      );
    }

    res.status(upstream.status);
    const sessionHeader = upstream.headers.get('x-playground-session');
    if (sessionHeader && onSessionId) {
      await onSessionId(sessionHeader);
    }
    for (const headerName of SSE_PASSTHROUGH_HEADERS) {
      const value = upstream.headers.get(headerName);
      if (value) res.setHeader(headerName, value);
    }
    if (!res.getHeader('content-type')) {
      res.setHeader('content-type', 'text/event-stream; charset=utf-8');
    }
    res.setHeader('cache-control', 'no-cache, no-transform');
    res.setHeader('x-accel-buffering', 'no');
    res.flushHeaders();

    try {
      const nodeStream = Readable.fromWeb(
        upstream.body as unknown as import('node:stream/web').ReadableStream,
      );
      await pipeline(nodeStream, res);
    } catch (error) {
      if (abortController.signal.aborted) {
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Upstream SSE pipe interrupted: ${message}`);
      if (!res.writableEnded) {
        res.end();
      }
    }
  }

  private async fetchUpstream(
    path: string,
    options: {
      method: 'GET' | 'POST';
      body?: Record<string, unknown>;
      delegationToken?: string;
      signal?: AbortSignal;
    },
  ): Promise<globalThis.Response> {
    const baseUrl = this.resolveBaseUrl();
    const headers: Record<string, string> = {
      Accept: 'text/event-stream, application/json',
    };

    const internalApiKey = this.config.get<string>('AGENT_INTERNAL_API_KEY');
    if (internalApiKey) {
      headers['X-Internal-Api-Key'] = internalApiKey;
    }
    if (options.delegationToken) {
      headers['Authorization'] = `Bearer ${options.delegationToken}`;
    }
    if (options.body) {
      headers['Content-Type'] = 'application/json';
    }

    try {
      return await fetch(`${baseUrl}${path}`, {
        method: options.method,
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: options.signal,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to reach agent-core (${path}): ${message}`);
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.UPSTREAM_UNAVAILABLE,
      );
    }
  }

  private async toDomainException(
    upstream: globalThis.Response,
  ): Promise<AiAssistantDomainException> {
    const text = await upstream.text().catch(() => '');
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Keep raw upstream text when not JSON
    }
    return new AiAssistantDomainException(
      AiAssistantErrorCodes.UPSTREAM_ERROR,
      {
        upstreamStatus: upstream.status,
        upstreamBody: parsed,
      },
    );
  }

  private compactObject(obj: object): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (value !== undefined) {
        result[key] = value;
      }
    }
    return result;
  }

  private resolveBaseUrl(): string {
    const raw = this.config.get<string>('AGENT_CORE_BASE_URL')?.trim();
    if (!raw) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.NOT_CONFIGURED,
        'AGENT_CORE_BASE_URL is not configured',
      );
    }
    return raw.replace(/\/+$/, '');
  }
}
