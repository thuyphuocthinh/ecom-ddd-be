import { DomainException, ErrorCode } from '@/core/index.js';

export class VoucherDomainException extends DomainException {
  constructor(
    public readonly error: ErrorCode,
    details?: unknown,
  ) {
    super(error, details);
  }
}
