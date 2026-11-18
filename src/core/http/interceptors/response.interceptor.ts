import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

/** The key Nest stores on a route marked with @Sse() (`SSE_METADATA` in @nestjs/common). */
export const SSE_METADATA = '__sse__';

export interface StandardResponse<T> {
  statusCode: number;
  message: string;
  data: T;
  meta?: any;
}

@Injectable()
export class ResponseInterceptor<T> implements NestInterceptor<
  T,
  StandardResponse<T>
> {
  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<StandardResponse<T>> {
    // A server-sent-events route sends its messages as they are: wrapping each one in
    // { statusCode, message, data } would break the stream format.
    if (Reflect.getMetadata(SSE_METADATA, context.getHandler())) {
      return next.handle();
    }

    return next.handle().pipe(
      map((result) => {
        // StreamableFile routes send raw binary streams: wrapping in { statusCode, message, data }
        // would serialize the stream object into plain JSON instead of piping binary chunks.
        if (result instanceof StreamableFile) {
          return result as any;
        }

        const statusCode = context.switchToHttp().getResponse().statusCode;

        // HTTP 204 No Content MUST NOT contain a message body (RFC 7231 / RFC 9110).
        // Wrapping into JSON violates HTTP standards and causes client parsing errors.
        if (statusCode === 204) {
          return result as any;
        }

        if (
          result &&
          typeof result === 'object' &&
          'data' in result &&
          'meta' in result
        ) {
          const paginatedResult = result as any;
          return {
            statusCode,
            message: 'Success',
            data: paginatedResult.data,
            meta: paginatedResult.meta,
          } as StandardResponse<T>;
        }

        return {
          statusCode,
          message: 'Success',
          data: result,
        } as StandardResponse<T>;
      }),
    );
  }
}
