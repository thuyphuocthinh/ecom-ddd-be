import { BadRequestException, HttpStatus } from '@nestjs/common';
import { WsException } from '@nestjs/websockets';
import { describe, expect, it } from 'vitest';
import { DomainException } from '../../domain/exceptions/domain.exception.js';
import {
  AuthErrorCodes,
  CoreErrorCodes,
} from '../../domain/exceptions/error-codes.js';
import { buildProblemDetails } from './problem-details.mapper.js';

describe('buildProblemDetails', () => {
  it('maps DomainException to RFC 9457 ProblemDetailsResponse with retryAfterSeconds', () => {
    const err = new DomainException(AuthErrorCodes.TOKEN_REVOKED, {
      retryAfterSeconds: 30,
    });

    const { problem, retryAfterSeconds } = buildProblemDetails(err, {
      instance: 'ws://system:heartbeat',
      traceId: 'trace-1',
    });

    expect(retryAfterSeconds).toBe(30);
    expect(problem).toMatchObject({
      status: AuthErrorCodes.TOKEN_REVOKED.status,
      statusCode: AuthErrorCodes.TOKEN_REVOKED.status,
      code: AuthErrorCodes.TOKEN_REVOKED.code,
      detail: AuthErrorCodes.TOKEN_REVOKED.message,
      message: AuthErrorCodes.TOKEN_REVOKED.message,
      instance: 'ws://system:heartbeat',
      trace_id: 'trace-1',
      traceId: 'trace-1',
    });
  });

  it('unwraps WsException wrapping HttpException validation errors with invalid_params', () => {
    const httpErr = new BadRequestException({
      code: CoreErrorCodes.VALIDATION_ERROR.code,
      message: 'Dữ liệu đầu vào không hợp lệ',
      invalid_params: [{ name: 'title', reason: 'title should not be empty' }],
    });

    const { problem } = buildProblemDetails(new WsException(httpErr), {
      instance: 'ws://test',
      traceId: 'trace-2',
    });

    expect(problem.status).toBe(HttpStatus.BAD_REQUEST);
    expect(problem.code).toBe(CoreErrorCodes.VALIDATION_ERROR.code);
    expect(problem.invalid_params).toEqual([
      { name: 'title', reason: 'title should not be empty' },
    ]);
  });

  it('maps plain string WsException to 400 WS_ERROR', () => {
    const { problem } = buildProblemDetails(new WsException('Invalid frame'), {
      instance: 'ws://ping',
      traceId: 'trace-3',
    });

    expect(problem.status).toBe(HttpStatus.BAD_REQUEST);
    expect(problem.code).toBe('WS_ERROR');
    expect(problem.detail).toBe('Invalid frame');
  });
});
