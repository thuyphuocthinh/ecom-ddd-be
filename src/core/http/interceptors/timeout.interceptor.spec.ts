import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  ExecutionContext,
  CallHandler,
  RequestTimeoutException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { of, delay } from 'rxjs';
import { TimeoutInterceptor } from './timeout.interceptor.js';
import {
  TIMEOUT_KEY,
  SKIP_TIMEOUT_KEY,
} from '../decorators/timeout.decorator.js';

describe('TimeoutInterceptor', () => {
  let interceptor: TimeoutInterceptor;
  let reflector: Reflector;
  let context: ExecutionContext;

  beforeEach(() => {
    reflector = new Reflector();
    interceptor = new TimeoutInterceptor(reflector);
    context = {
      getHandler: () => ({}),
      getClass: () => ({}),
    } as unknown as ExecutionContext;
  });

  it('cho phép request hoàn thành bình thường khi phản hồi nhanh hơn thời gian timeout', async () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
    const next: CallHandler = {
      handle: () => of({ success: true }),
    };

    const result = await new Promise((resolve, reject) => {
      interceptor.intercept(context, next).subscribe({
        next: resolve,
        error: reject,
      });
    });

    expect(result).toEqual({ success: true });
  });

  it('ném RequestTimeoutException khi request vượt quá thời gian timeout mặc định', async () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
      if (key === TIMEOUT_KEY) return 50; // Custom 50ms cho test chạy nhanh
      return undefined;
    });

    const next: CallHandler = {
      handle: () => of({ success: true }).pipe(delay(150)),
    };

    await expect(
      new Promise((resolve, reject) => {
        interceptor.intercept(context, next).subscribe({
          next: resolve,
          error: reject,
        });
      }),
    ).rejects.toThrow(RequestTimeoutException);
  });

  it('bỏ qua timeout hoàn toàn khi có decorator @SkipTimeout()', async () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
      if (key === SKIP_TIMEOUT_KEY) return true;
      if (key === TIMEOUT_KEY) return 10;
      return undefined;
    });

    const next: CallHandler = {
      handle: () => of({ streamed: true }).pipe(delay(50)),
    };

    const result = await new Promise((resolve, reject) => {
      interceptor.intercept(context, next).subscribe({
        next: resolve,
        error: reject,
      });
    });

    expect(result).toEqual({ streamed: true });
  });
});
