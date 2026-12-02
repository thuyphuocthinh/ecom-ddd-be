import { DomainException, type ErrorCode } from '@/core/index.js';

export class SupportDomainException extends DomainException {
  constructor(
    public readonly error: ErrorCode,
    customMessageOrDetails?: string | unknown,
    details?: unknown,
  ) {
    super(error, customMessageOrDetails, details);
  }
}
