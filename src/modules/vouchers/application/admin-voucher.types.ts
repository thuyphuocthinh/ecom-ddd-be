import type { VoucherType } from '@prisma/client';
import type { VoucherStatus } from '../domain/index.js';

/**
 * What the admin voucher service takes in and gives back. The DTO classes in `presentation/dtos`
 * `implements` these, so the application layer never has to import from the presentation layer.
 */

export interface AdminVoucherFilter {
  page?: number;
  limit?: number;
  status?: VoucherStatus;
  type?: VoucherType;
  /** Matches the code or the name */
  q?: string;
}

export interface AdminVoucherInput {
  code: string;
  name: string;
  type: VoucherType;
  value: number;
  maxDiscount?: number;
  minOrderValue?: number;
  totalLimit: number;
  perUserLimit?: number;
  startsAt: string;
  endsAt: string;
  active?: boolean;
  notifyCustomers?: boolean;
}

/** Only the fields that are present change; `maxDiscount: null` removes the cap. */
export interface AdminVoucherChanges {
  name?: string;
  type?: VoucherType;
  value?: number;
  maxDiscount?: number | null;
  minOrderValue?: number;
  totalLimit?: number;
  perUserLimit?: number;
  startsAt?: string;
  endsAt?: string;
  active?: boolean;
}

export interface AdminVoucherView {
  id: string;
  code: string;
  name: string;
  discountType: VoucherType;
  discountValue: number;
  maxDiscountAmount?: number;
  minOrderValue: number;
  usageLimit: number;
  usagePerUser: number;
  usedCount: number;
  startDate: string;
  endDate: string;
  status: VoucherStatus;
  scope: string;
  createdAt: string;
}

export interface AdminVoucherKpis {
  activeCount: number;
  totalUsedCount: number;
  totalRevenueDriven: number;
  totalDiscountAmount: number;
}

export interface AdminVoucherNotifyResult {
  voucherId: string;
  code: string;
  queued: true;
}
