import { DomainException, ErrorCode } from '@/core/index.js';

export class UserDomainException extends DomainException {
  constructor(
    public readonly error: ErrorCode,
    customMessageOrDetails?: string | unknown,
    details?: unknown,
  ) {
    super(error, customMessageOrDetails, details);
  }
}
