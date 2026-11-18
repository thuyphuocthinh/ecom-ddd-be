import { of } from 'rxjs';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { LoggingInterceptor } from './logging.interceptor.js';
import type { ClsService } from 'nestjs-cls';

describe('LoggingInterceptor', () => {
  let interceptor: LoggingInterceptor;
  let logSpy: any;

  beforeEach(() => {
    logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
  });

  function createMockContext(
    method = 'GET',
    url = '/api/v1/test',
    statusCode = 200,
  ): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ method, url }),
        getResponse: () => ({ statusCode }),
      }),
    } as unknown as ExecutionContext;
  }

  it('logs incoming and outgoing requests without traceId when ClsService is not provided', () => {
    interceptor = new LoggingInterceptor();
    const context = createMockContext('GET', '/api/v1/products', 200);
    const next: CallHandler = { handle: () => of({ success: true }) };

    interceptor.intercept(context, next).subscribe();

    expect(logSpy).toHaveBeenCalledWith(
      'Incoming Request GET /api/v1/products',
    );
    expect(logSpy).toHaveBeenCalledWith(
      expect.stringMatching(
        /^Outgoing Response GET \/api\/v1\/products - 200 - \d+ms$/,
      ),
    );
  });

  it('prefixes logs with [traceId] when ClsService provides an ID', () => {
    const mockCls = {
      getId: () => 'trace-abc-123',
    } as unknown as ClsService;

    interceptor = new LoggingInterceptor(mockCls);
    const context = createMockContext('POST', '/api/v1/orders', 201);
    const next: CallHandler = { handle: () => of({ success: true }) };

    interceptor.intercept(context, next).subscribe();

    expect(logSpy).toHaveBeenCalledWith(
      '[trace-abc-123] Incoming Request POST /api/v1/orders',
    );
    expect(logSpy).toHaveBeenCalledWith(
      expect.stringMatching(
        /^\[trace-abc-123\] Outgoing Response POST \/api\/v1\/orders - 201 - \d+ms$/,
      ),
    );
  });
});
