import { HttpStatus } from '@nestjs/common';
import { ErrorCode } from './error-codes.js';

export class DomainException extends Error {
  public readonly code: string;
  public readonly status: HttpStatus;
  public readonly details?: unknown;

  constructor(
    errorCode: ErrorCode,
    customMessageOrDetails?: string | unknown,
    details?: unknown,
  ) {
    const isCustomMessage = typeof customMessageOrDetails === 'string';
    const message = isCustomMessage
      ? customMessageOrDetails
      : errorCode.message;
    const finalDetails = isCustomMessage ? details : customMessageOrDetails;

    super(message);
    this.name = 'DomainException';
    this.code = errorCode.code;
    this.status = errorCode.status;
    this.details = finalDetails;
  }
}
