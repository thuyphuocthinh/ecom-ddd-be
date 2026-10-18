import { DomainException, ErrorCode } from '@/core/index.js';

export class OrderDomainException extends DomainException {
  constructor(
    public readonly error: ErrorCode,
    customMessageOrDetails?: string | unknown,
    details?: unknown,
  ) {
    super(error, customMessageOrDetails, details);
  }
}
