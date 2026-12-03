import { HttpException, HttpStatus } from '@nestjs/common';
import { WsException } from '@nestjs/websockets';
import { DomainException } from '../../domain/exceptions/domain.exception.js';
import { CoreErrorCodes } from '../../domain/exceptions/error-codes.js';
import {
  buildErrorTypeUri,
  type InvalidParam,
  type ProblemDetailsResponse,
} from '../types/problem-details.js';

export interface ProblemDetailsContext {
  instance: string;
  traceId: string;
}

export interface MappedProblemDetails {
  problem: ProblemDetailsResponse;
  retryAfterSeconds?: number;
}

/** Chuyển đổi HTTP Status Code sang tiêu đề ngắn gọn (HTTP Title / Reason Phrase) */
export function getHttpStatusTitle(status: number): string {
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

/**
 * Pure RFC 9457 Problem Details mapper dùng chung cho cả HTTP (`AllExceptionsFilter`)
 * và WebSocket (`WebsocketExceptionsFilter`).
 */
export function buildProblemDetails(
  exception: unknown,
  ctx: ProblemDetailsContext,
): MappedProblemDetails {
  const unwrapped =
    exception instanceof WsException ? exception.getError() : exception;

  let status = HttpStatus.INTERNAL_SERVER_ERROR;
  let message: string = CoreErrorCodes.SYSTEM_ERROR.message;
  let code: string = CoreErrorCodes.SYSTEM_ERROR.code;
  let errors: unknown = null;
  let invalidParams: InvalidParam[] | undefined;
  let retryAfterSeconds: number | undefined;

  if (unwrapped instanceof DomainException) {
    status = unwrapped.status;
    message = unwrapped.message;
    code = unwrapped.code;
    errors = unwrapped.details ?? null;

    const details = unwrapped.details as
      | { invalid_params?: InvalidParam[]; retryAfterSeconds?: number }
      | undefined;
    if (Array.isArray(details?.invalid_params)) {
      invalidParams = details.invalid_params;
    }
    if (
      typeof details?.retryAfterSeconds === 'number' &&
      details.retryAfterSeconds > 0
    ) {
      retryAfterSeconds = details.retryAfterSeconds;
    }
  } else if (unwrapped instanceof HttpException) {
    status = unwrapped.getStatus();
    const res = unwrapped.getResponse() as Record<string, unknown> | string;

    if (typeof res === 'object' && res !== null) {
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
        message = CoreErrorCodes.VALIDATION_ERROR.message;
        code = CoreErrorCodes.VALIDATION_ERROR.code;
        errors = res.message;
        invalidParams = (res.message as string[]).map((msg) => ({
          name: 'request',
          reason: String(msg),
        }));
      } else {
        message = (res.message as string) || unwrapped.message;
        code = (res.code as string) || `HTTP_${status}`;
        if (res.errors) errors = res.errors;
      }
    } else {
      message = unwrapped.message;
      code = `HTTP_${status}`;
    }
  } else if (isMulterError(unwrapped)) {
    status =
      unwrapped.code === 'LIMIT_FILE_SIZE'
        ? HttpStatus.PAYLOAD_TOO_LARGE
        : HttpStatus.BAD_REQUEST;
    message = unwrapped.message;
    code = `HTTP_${status}`;
    invalidParams = [
      { name: 'file', reason: unwrapped.message, code: unwrapped.code },
    ];
  } else if (unwrapped instanceof SyntaxError && 'body' in unwrapped) {
    status = HttpStatus.BAD_REQUEST;
    message = 'Định dạng payload JSON không hợp lệ';
    code = 'MALFORMED_JSON_PAYLOAD';
  } else if (exception instanceof WsException) {
    status = HttpStatus.BAD_REQUEST;
    code = 'WS_ERROR';
    message =
      typeof unwrapped === 'string'
        ? unwrapped
        : (unwrapped as { message?: string } | null)?.message ||
          'WebSocket request error';
  }

  return {
    retryAfterSeconds,
    problem: {
      type: buildErrorTypeUri(code),
      title: getHttpStatusTitle(status),
      status,
      detail: message,
      instance: ctx.instance,
      code,
      ...(invalidParams ? { invalid_params: invalidParams } : {}),
      trace_id: ctx.traceId,
      timestamp: new Date().toISOString(),
      statusCode: status,
      message,
      ...(errors !== null && errors !== undefined ? { errors } : {}),
      traceId: ctx.traceId,
    },
  };
}
