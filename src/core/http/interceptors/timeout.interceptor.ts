import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  RequestTimeoutException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, TimeoutError, throwError } from 'rxjs';
import { catchError, timeout } from 'rxjs/operators';
import {
  TIMEOUT_KEY,
  SKIP_TIMEOUT_KEY,
} from '../decorators/timeout.decorator.js';

@Injectable()
export class TimeoutInterceptor implements NestInterceptor {
  private readonly defaultTimeoutMs: number;

  constructor(private readonly reflector: Reflector) {
    this.defaultTimeoutMs = Number(process.env.REQUEST_TIMEOUT_MS) || 15_000;
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_TIMEOUT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (skip) {
      return next.handle();
    }

    const customTimeout = this.reflector.getAllAndOverride<number>(
      TIMEOUT_KEY,
      [context.getHandler(), context.getClass()],
    );

    const timeoutDuration = customTimeout ?? this.defaultTimeoutMs;

    return next.handle().pipe(
      timeout(timeoutDuration),
      catchError((err) => {
        if (err instanceof TimeoutError) {
          return throwError(
            () =>
              new RequestTimeoutException(
                `Yêu cầu vượt quá thời gian xử lý cho phép (${timeoutDuration}ms)`,
              ),
          );
        }
        return throwError(() => err);
      }),
    );
  }
}
