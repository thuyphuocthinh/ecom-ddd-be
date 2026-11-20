import { DomainException, type ErrorCode } from '@/core/index.js';

export class ShippingDomainException extends DomainException {
  constructor(
    public readonly error: ErrorCode,
    customMessageOrDetails?: string | unknown,
    details?: unknown,
  ) {
    super(error, customMessageOrDetails, details);
  }
}
