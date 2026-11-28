import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response, Request } from 'express';
import { ClsService } from 'nestjs-cls';
import { DomainException } from '../../domain/exceptions/domain.exception.js';
import { CoreErrorCodes } from '../../domain/exceptions/error-codes.js';
import { randomUUID } from 'crypto';
import {
  buildErrorTypeUri,
  type ProblemDetailsResponse,
  type InvalidParam,
} from '../types/problem-details.js';

/** Chuyển đổi HTTP Status Code sang tiêu đề ngắn gọn (HTTP Title / Reason Phrase) */
function getHttpStatusTitle(status: number): string {
  const titles: Record<number, string> = {
    [HttpStatus.BAD_REQUEST]: 'Bad Request',
    [HttpStatus.UNAUTHORIZED]: 'Unauthorized',
    [HttpStatus.FORBIDDEN]: 'Forbidden',
    [HttpStatus.NOT_FOUND]: 'Not Found',
    [HttpStatus.REQUEST_TIMEOUT]: 'Request Timeout',
    [HttpStatus.CONFLICT]: 'Conflict',
    [HttpStatus.UNPROCESSABLE_ENTITY]: 'Unprocessable Content',
    [HttpStatus.TOO_MANY_REQUESTS]: 'Too Many Requests',
    [HttpStatus.PAYLOAD_TOO_LARGE]: 'Payload Too Large',
    [HttpStatus.INTERNAL_SERVER_ERROR]: 'Internal Server Error',
    [HttpStatus.BAD_GATEWAY]: 'Bad Gateway',
    [HttpStatus.SERVICE_UNAVAILABLE]: 'Service Unavailable',
  };
  return titles[status] || 'Error';
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly cls: ClsService) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const traceId = this.cls.getId() || randomUUID();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = CoreErrorCodes.SYSTEM_ERROR.message;
    let code = CoreErrorCodes.SYSTEM_ERROR.code;
    let errors: unknown = null;
    let invalidParams: InvalidParam[] | undefined = undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse() as Record<string, unknown> | string;

      if (typeof res === 'object' && res !== null) {
        // 1. Trường hợp lỗi ném từ ValidationExceptionFactory
        if (Array.isArray(res.invalid_params)) {
          message =
            (res.message as string) || CoreErrorCodes.VALIDATION_ERROR.message;
          code = (res.code as string) || CoreErrorCodes.VALIDATION_ERROR.code;
          invalidParams = res.invalid_params as InvalidParam[];
          errors = res.invalid_params;
        } else if (
          status === HttpStatus.BAD_REQUEST &&
          Array.isArray(res.message)
        ) {
          // 2. Fallback cho mảng message chuỗi thô từ ValidationPipe mặc định
          message = CoreErrorCodes.VALIDATION_ERROR.message;
          code = CoreErrorCodes.VALIDATION_ERROR.code;
          errors = res.message;
          invalidParams = (res.message as string[]).map((msg) => ({
            name: 'request',
            reason: String(msg),
          }));
        } else {
          // 3. HttpException thông thường
          message = (res.message as string) || exception.message;
          code = (res.code as string) || `HTTP_${status}`;
          if (res.errors) errors = res.errors;
        }
      } else {
        message = exception.message;
        code = `HTTP_${status}`;
      }
    } else if (exception instanceof DomainException) {
      status = exception.status;
      message = exception.message;
      code = exception.code;
      errors = exception.details || null;

      if (
        exception.details &&
        typeof exception.details === 'object' &&
        Array.isArray(
          (exception.details as { invalid_params?: unknown }).invalid_params,
        )
      ) {
        invalidParams = (
          exception.details as { invalid_params: InvalidParam[] }
        ).invalid_params;
      }

      // Đặt Retry-After header nếu domain exception yêu cầu
      const retryAfter = (exception.details as { retryAfterSeconds?: unknown })
        ?.retryAfterSeconds;
      if (typeof retryAfter === 'number' && retryAfter > 0) {
        response.setHeader('Retry-After', String(Math.ceil(retryAfter)));
      }
    } else if (isMulterError(exception)) {
      status =
        exception.code === 'LIMIT_FILE_SIZE'
          ? HttpStatus.PAYLOAD_TOO_LARGE
          : HttpStatus.BAD_REQUEST;
      message = exception.message;
      code = `HTTP_${status}`;
      invalidParams = [
        { name: 'file', reason: exception.message, code: exception.code },
      ];
    } else if (exception instanceof SyntaxError && 'body' in exception) {
      status = HttpStatus.BAD_REQUEST;
      message = 'Định dạng payload JSON không hợp lệ';
      code = 'MALFORMED_JSON_PAYLOAD';
    }

    // Ghi log lỗi an toàn
    this.logger.error(
      `${request.method} ${request.url} - ${status} - ${message}`,
      exception instanceof Error ? exception.stack : '',
    );

    // Bắt buộc đặt Header RFC 9457
    response.setHeader('Content-Type', 'application/problem+json');

    const problemResponse: ProblemDetailsResponse = {
      // Chuẩn RFC 9457
      type: buildErrorTypeUri(code),
      title: getHttpStatusTitle(status),
      status,
      detail: message,
      instance: request.originalUrl || request.url,
      code,
      ...(invalidParams ? { invalid_params: invalidParams } : {}),
      trace_id: traceId,
      timestamp: new Date().toISOString(),

      // Backward Compatibility
      statusCode: status,
      message,
      ...(errors !== null && errors !== undefined ? { errors } : {}),
      traceId,
    };

    response.status(status).json(problemResponse);
  }
}

interface MulterErrorLike extends Error {
  code: string;
}

function isMulterError(exception: unknown): exception is MulterErrorLike {
  return (
    exception instanceof Error &&
    exception.name === 'MulterError' &&
    typeof (exception as { code?: unknown }).code === 'string'
  );
}
