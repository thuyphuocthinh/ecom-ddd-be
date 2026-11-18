import { describe, it, expect, vi, beforeEach } from 'vitest';
import { of } from 'rxjs';
import { BadRequestException } from '@nestjs/common';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IdempotencyInterceptor } from './idempotency.interceptor.js';
import type { IdempotencyService } from '../../infrastructure/redis/idempotency/idempotency.service.js';

describe('IdempotencyInterceptor', () => {
  let interceptor: IdempotencyInterceptor;
  let reflector: Reflector;
  let idempotencyService: { execute: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    reflector = new Reflector();
    idempotencyService = {
      execute: vi.fn(),
    };
    interceptor = new IdempotencyInterceptor(
      reflector,
      idempotencyService as unknown as IdempotencyService,
    );
  });

  function createMockContext(options: {
    decoratorOptions?: any;
    headers?: Record<string, string>;
    body?: any;
    params?: any;
    user?: any;
    method?: string;
    routePath?: string;
  }): ExecutionContext {
    const {
      decoratorOptions,
      headers = {},
      body = {},
      params = {},
      user = undefined,
      method = 'POST',
      routePath = '/api/v1/resource',
    } = options;

    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(decoratorOptions);

    return {
      getHandler: () => () => {},
      getClass: () => () => {},
      switchToHttp: () => ({
        getRequest: () => ({
          headers,
          body,
          params,
          user,
          method,
          path: routePath,
          route: { path: routePath },
        }),
        getResponse: () => ({
          setHeader: vi.fn(),
        }),
      }),
    } as unknown as ExecutionContext;
  }

  it('passes through directly when route does not have @Idempotent decorator', async () => {
    const context = createMockContext({ decoratorOptions: undefined });
    const next: CallHandler = { handle: () => of({ done: true }) };

    const observable = await interceptor.intercept(context, next);
    let result: any;
    observable.subscribe((val) => (result = val));

    expect(result).toEqual({ done: true });
    expect(idempotencyService.execute).not.toHaveBeenCalled();
  });

  it('passes through directly when no Idempotency-Key header is sent and required is false', async () => {
    const context = createMockContext({
      decoratorOptions: { scope: 'test:scope', required: false },
      headers: {},
    });
    const next: CallHandler = { handle: () => of({ unshielded: true }) };

    const observable = await interceptor.intercept(context, next);
    let result: any;
    observable.subscribe((val) => (result = val));

    expect(result).toEqual({ unshielded: true });
    expect(idempotencyService.execute).not.toHaveBeenCalled();
  });

  it('throws BadRequestException when Idempotency-Key header is missing and required is true', async () => {
    const context = createMockContext({
      decoratorOptions: { required: true },
      headers: {},
    });
    const next: CallHandler = { handle: () => of({}) };

    await expect(interceptor.intercept(context, next)).rejects.toThrow(
      BadRequestException,
    );
    expect(idempotencyService.execute).not.toHaveBeenCalled();
  });

  it('delegates to IdempotencyService with calculated fingerprint and scoped key', async () => {
    idempotencyService.execute.mockResolvedValueOnce({ created: true });

    const context = createMockContext({
      decoratorOptions: { scope: 'admin:catalog:product' },
      headers: { 'idempotency-key': 'client-req-001' },
      body: { name: 'iPhone 16', price: 999 },
      user: { id: 'usr-admin-1' },
    });
    const next: CallHandler = { handle: () => of({ created: true }) };

    const observable = await interceptor.intercept(context, next);
    let result: any;
    observable.subscribe((val) => (result = val));

    expect(result).toEqual({ created: true });
    expect(idempotencyService.execute).toHaveBeenCalledOnce();

    const [key, fingerprint, action, scope] =
      idempotencyService.execute.mock.calls[0];
    expect(key).toBe('client-req-001');
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(scope).toBe('admin:catalog:product:usr-admin-1');

    // Verify action execution
    const actionResult = await action();
    expect(actionResult).toEqual({ created: true });
  });

  it('does not append user ID to scope if isolateByUser is false', async () => {
    idempotencyService.execute.mockResolvedValueOnce({ done: true });

    const context = createMockContext({
      decoratorOptions: { scope: 'public:webhook', isolateByUser: false },
      headers: { 'idempotency-key': 'wh-webhook-001' },
      user: { id: 'usr-999' },
    });
    const next: CallHandler = { handle: () => of({ done: true }) };

    await interceptor.intercept(context, next);

    const scope = idempotencyService.execute.mock.calls[0][3];
    expect(scope).toBe('public:webhook');
  });

  it('falls back to method:path scope if no scope is explicitly specified', async () => {
    idempotencyService.execute.mockResolvedValueOnce({ done: true });

    const context = createMockContext({
      decoratorOptions: {},
      headers: { 'idempotency-key': 'key-auto' },
      method: 'POST',
      routePath: '/api/v1/orders',
    });
    const next: CallHandler = { handle: () => of({ done: true }) };

    await interceptor.intercept(context, next);

    const scope = idempotencyService.execute.mock.calls[0][3];
    expect(scope).toBe('POST:/api/v1/orders');
  });

  it('treats whitespace-only Idempotency-Key header as missing', async () => {
    const context = createMockContext({
      decoratorOptions: { required: false },
      headers: { 'idempotency-key': '   ' },
    });
    const next: CallHandler = { handle: () => of({ passthrough: true }) };

    const observable = await interceptor.intercept(context, next);
    let result: any;
    observable.subscribe((val) => (result = val));

    expect(result).toEqual({ passthrough: true });
    expect(idempotencyService.execute).not.toHaveBeenCalled();
  });

  it('propagates exceptions thrown by the underlying action or service', async () => {
    idempotencyService.execute.mockRejectedValueOnce(
      new Error('Conflict or validation failure'),
    );

    const context = createMockContext({
      decoratorOptions: { scope: 'test' },
      headers: { 'idempotency-key': 'valid-key-001' },
    });
    const next: CallHandler = { handle: () => of({}) };

    await expect(interceptor.intercept(context, next)).rejects.toThrow(
      'Conflict or validation failure',
    );
  });

  it('throws BadRequestException when Idempotency-Key format is invalid', async () => {
    const context = createMockContext({
      decoratorOptions: { scope: 'test' },
      headers: { 'idempotency-key': 'short' }, // < 8 characters
    });
    const next: CallHandler = { handle: () => of({}) };

    await expect(interceptor.intercept(context, next)).rejects.toThrow(
      BadRequestException,
    );
    expect(idempotencyService.execute).not.toHaveBeenCalled();
  });

  it('sets Idempotency-Replayed header when request is replayed from cache', async () => {
    idempotencyService.execute.mockImplementation(
      async (key, fp, action, scope, onReplay) => {
        onReplay?.();
        return { replayedData: true };
      },
    );

    const setHeaderSpy = vi.fn();
    const context = {
      getHandler: () => () => {},
      getClass: () => () => {},
      switchToHttp: () => ({
        getRequest: () => ({
          headers: { 'idempotency-key': 'valid-key-001' },
          body: {},
          params: {},
          method: 'POST',
          path: '/test',
          route: { path: '/test' },
        }),
        getResponse: () => ({
          setHeader: setHeaderSpy,
        }),
      }),
    } as unknown as ExecutionContext;
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue({ scope: 'test' });
    const next: CallHandler = { handle: () => of({}) };

    const observable = await interceptor.intercept(context, next);
    let result: any;
    observable.subscribe((val) => (result = val));

    expect(result).toEqual({ replayedData: true });
    expect(setHeaderSpy).toHaveBeenCalledWith('Idempotency-Replayed', 'true');
  });
});
