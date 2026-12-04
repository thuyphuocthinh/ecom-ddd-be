import { randomUUID } from 'node:crypto';
import type { VoucherType } from '@prisma/client';

export const VOUCHER_PUBLISHED = 'voucher.published';

export interface VoucherPublishedEventPayload {
  voucherId: string;
  code: string;
  name: string;
  type: VoucherType;
  value: number;
  maxDiscount: number | null;
  minOrderValue: number;
  startsAt: string;
  endsAt: string;
}

export function voucherPublishedEvent(payload: VoucherPublishedEventPayload) {
  return {
    id: randomUUID(),
    type: VOUCHER_PUBLISHED,
    aggregateId: payload.voucherId,
    payload,
  };
}
