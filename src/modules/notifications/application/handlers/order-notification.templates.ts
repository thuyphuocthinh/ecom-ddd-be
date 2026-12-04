import { StringUtil } from '@/core/index.js';
import type { NotificationCopy } from './base-notification.handler.js';

export interface OrderEventContext {
  orderId: string;
  userId: string | null;
  paymentMethod?: 'COD' | 'ONLINE';
  total?: number;
  amount?: number;
  to: string | null;
  carrier?: string;
  trackingCode?: string;
}

/** Parse toàn bộ biến Order/Payment duy nhất 1 lần ở cửa vào handler. */
export function parseOrderEventContext(
  data: Record<string, unknown>,
): OrderEventContext | null {
  const orderId = StringUtil.nonEmpty(data.orderId);
  if (!orderId) return null;

  const paymentMethod =
    data.paymentMethod === 'COD' || data.paymentMethod === 'ONLINE'
      ? data.paymentMethod
      : undefined;

  return {
    orderId,
    userId: StringUtil.nonEmpty(data.userId),
    paymentMethod,
    total:
      typeof data.total === 'number' && Number.isFinite(data.total)
        ? data.total
        : undefined,
    amount:
      typeof data.amount === 'number' && Number.isFinite(data.amount)
        ? data.amount
        : undefined,
    to: StringUtil.nonEmpty(data.to),
    carrier: StringUtil.nonEmpty(data.carrier) ?? undefined,
    trackingCode: StringUtil.nonEmpty(data.trackingCode) ?? undefined,
  };
}

export type OrderCopyKey =
  | 'ORDER_CREATED_CUSTOMER'
  | 'ORDER_CREATED_ADMIN'
  | 'ORDER_CANCELLED_CUSTOMER'
  | 'ORDER_CANCELLED_ADMIN'
  | 'ORDER_EXPIRED_CUSTOMER'
  | 'ORDER_SHIPPING_CUSTOMER'
  | 'ORDER_DELIVERED_CUSTOMER'
  | 'PAYMENT_SUCCEEDED_CUSTOMER'
  | 'PAYMENT_SUCCEEDED_ADMIN'
  | 'PAYMENT_FAILED_CUSTOMER'
  | 'PAYMENT_REFUNDED_CUSTOMER'
  | 'PAYMENT_REFUNDED_ADMIN';

interface FormattedOrderVars {
  code: string;
  isCod: boolean;
  totalSuffix: string;
  amountText: string;
  trackingSuffix: string;
}

export const ORDER_NOTIFICATION_TITLES: Record<OrderCopyKey, string> = {
  ORDER_CREATED_CUSTOMER: 'Đặt hàng thành công',
  ORDER_CREATED_ADMIN: 'Đơn hàng mới cần xử lý',
  ORDER_CANCELLED_CUSTOMER: 'Đơn hàng đã bị hủy',
  ORDER_CANCELLED_ADMIN: 'Đơn hàng đã bị hủy',
  ORDER_EXPIRED_CUSTOMER: 'Đơn hàng đã hết hạn thanh toán',
  ORDER_SHIPPING_CUSTOMER: 'Đơn hàng đang trên đường giao',
  ORDER_DELIVERED_CUSTOMER: 'Giao hàng thành công',
  PAYMENT_SUCCEEDED_CUSTOMER: 'Thanh toán thành công',
  PAYMENT_SUCCEEDED_ADMIN: 'Đơn hàng đã thanh toán',
  PAYMENT_FAILED_CUSTOMER: 'Thanh toán thất bại',
  PAYMENT_REFUNDED_CUSTOMER: 'Hoàn tiền thành công',
  PAYMENT_REFUNDED_ADMIN: 'Đã hoàn tiền đơn hàng',
};

const ORDER_BODY_BUILDERS: Record<
  OrderCopyKey,
  (v: FormattedOrderVars) => string
> = {
  ORDER_CREATED_CUSTOMER: (v) =>
    v.isCod
      ? `Đơn hàng ${v.code}${v.totalSuffix} đã được đặt và xác nhận.`
      : `Đơn hàng ${v.code}${v.totalSuffix} đã được tạo thành công.`,
  ORDER_CREATED_ADMIN: (v) => `Có đơn hàng mới ${v.code}${v.totalSuffix}.`,
  ORDER_CANCELLED_CUSTOMER: (v) => `Đơn hàng ${v.code} đã được hủy.`,
  ORDER_CANCELLED_ADMIN: (v) =>
    `Đơn hàng ${v.code} vừa chuyển sang trạng thái đã hủy.`,
  ORDER_EXPIRED_CUSTOMER: (v) =>
    `Đơn hàng ${v.code} đã hết thời gian thanh toán và bị đóng.`,
  ORDER_SHIPPING_CUSTOMER: (v) =>
    `Đơn hàng ${v.code} đã được bàn giao vận chuyển${v.trackingSuffix}.`,
  ORDER_DELIVERED_CUSTOMER: (v) =>
    `Đơn hàng ${v.code} đã được giao thành công. Cảm ơn bạn đã mua sắm!`,
  PAYMENT_SUCCEEDED_CUSTOMER: (v) =>
    `Đơn hàng ${v.code} đã thanh toán thành công${v.amountText ? ` số tiền ${v.amountText}` : ''}.`,
  PAYMENT_SUCCEEDED_ADMIN: (v) =>
    `Đơn hàng ${v.code} vừa ghi nhận thanh toán${v.amountText ? ` số tiền ${v.amountText}` : ''}.`,
  PAYMENT_FAILED_CUSTOMER: (v) =>
    `Giao dịch cho đơn hàng ${v.code} không thành công. Bạn có thể thử thanh toán lại.`,
  PAYMENT_REFUNDED_CUSTOMER: (v) =>
    `Đã hoàn tiền${v.amountText ? ` ${v.amountText}` : ''} cho đơn hàng ${v.code}.`,
  PAYMENT_REFUNDED_ADMIN: (v) =>
    `Đơn hàng ${v.code} đã hoàn tiền${v.amountText ? ` ${v.amountText}` : ''} thành công.`,
};

/** Pure template formatter: chỉ nhận ctx đã parse, trả về { title, body }. */
export function buildOrderCopy(
  key: OrderCopyKey,
  ctx: OrderEventContext,
): NotificationCopy {
  const formattedTotal =
    ctx.total !== undefined ? StringUtil.formatVnd(ctx.total) : '';
  const tracking = [
    ctx.carrier ? `qua ${ctx.carrier}` : '',
    ctx.trackingCode ? `(Mã vận đơn: ${ctx.trackingCode})` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const vars: FormattedOrderVars = {
    code: StringUtil.shortId(ctx.orderId),
    isCod: ctx.paymentMethod === 'COD',
    totalSuffix: formattedTotal ? ` (${formattedTotal})` : '',
    amountText:
      ctx.amount !== undefined ? StringUtil.formatVnd(ctx.amount) : '',
    trackingSuffix: tracking ? ` ${tracking}` : '',
  };

  return {
    title: ORDER_NOTIFICATION_TITLES[key],
    body: ORDER_BODY_BUILDERS[key](vars),
  };
}
