export enum OrderStatus {
  /** Placed, waiting to be paid (online) or to be confirmed (cash on delivery). */
  PENDING = 'PENDING',
  /** An online payment is running. */
  PAYMENT_PROCESSING = 'PAYMENT_PROCESSING',
  /** Paid, or cash on delivery accepted: the stock was taken out of the warehouse. */
  CONFIRMED = 'CONFIRMED',
  SHIPPING = 'SHIPPING',
  DELIVERED = 'DELIVERED',
  CANCELLED = 'CANCELLED',
  EXPIRED = 'EXPIRED',
}

export enum PaymentMethod {
  /** Paid before the goods leave. */
  ONLINE = 'ONLINE',
  /** Cash on delivery: nothing to wait for, the order is confirmed at once. */
  COD = 'COD',
}

/** Trạng thái thanh toán tổng hợp cấp đơn hàng, do Backend tính từ paymentMethod + OrderStatus + Payment records. */
export enum OrderPaymentStatus {
  /** COD: chưa thu tiền (đơn đang chờ / đang giao). */
  COD_UNPAID = 'COD_UNPAID',
  /** COD: đã giao và thu tiền mặt thành công. */
  COD_PAID = 'COD_PAID',
  /** Không phát sinh thu/hoàn tiền (COD huỷ/hết hạn hoặc ONLINE huỷ/hết hạn khi chưa thanh toán). */
  NOT_REQUIRED = 'NOT_REQUIRED',
  /** ONLINE: chưa thanh toán thành công. */
  UNPAID = 'UNPAID',
  /** ONLINE: đã thanh toán thành công. */
  PAID = 'PAID',
  /** ONLINE: đã thanh toán, đơn đã đóng và đang chờ/đang xử lý hoàn tiền. */
  REFUND_PENDING = 'REFUND_PENDING',
  /** ONLINE: đã hoàn tiền xong. */
  REFUNDED = 'REFUNDED',
}

interface Transition {
  from: OrderStatus;
  to: OrderStatus;
  /** Only orders paid this way may take this step; absent means both. */
  only?: PaymentMethod;
}

/**
 * Every move an order may make, and nothing else is allowed:
 *
 *   PENDING ──(COD)──────────────▶ CONFIRMED ──▶ SHIPPING ──▶ DELIVERED
 *      │                               │
 *      ├─(ONLINE)─▶ PAYMENT_PROCESSING ─(ONLINE)─▶ CONFIRMED
 *      │                  ├─(ONLINE)─▶ PENDING     (the payment failed, try again)
 *      │                  └─(ONLINE)─▶ EXPIRED     (the time to pay ran out, or the held stock was lost)
 *      ├──▶ CANCELLED ◀────────────────┘            (the customer cancels before delivery)
 *      └──▶ EXPIRED                                 (not paid in time, or the held stock was lost)
 *
 * DELIVERED, CANCELLED and EXPIRED are final. Only the payment module moves an order to or from
 * PAYMENT_PROCESSING (through StartOrderPayment, ReopenOrder, ExpireOrder and ConfirmOrder).
 */
export const TRANSITIONS: readonly Transition[] = [
  {
    from: OrderStatus.PENDING,
    to: OrderStatus.CONFIRMED,
    only: PaymentMethod.COD,
  },
  {
    from: OrderStatus.PENDING,
    to: OrderStatus.PAYMENT_PROCESSING,
    only: PaymentMethod.ONLINE,
  },
  {
    from: OrderStatus.PAYMENT_PROCESSING,
    to: OrderStatus.CONFIRMED,
    only: PaymentMethod.ONLINE,
  },
  {
    from: OrderStatus.PAYMENT_PROCESSING,
    to: OrderStatus.PENDING,
    only: PaymentMethod.ONLINE,
  },
  {
    from: OrderStatus.PAYMENT_PROCESSING,
    to: OrderStatus.EXPIRED,
    only: PaymentMethod.ONLINE,
  },
  { from: OrderStatus.PENDING, to: OrderStatus.CANCELLED },
  { from: OrderStatus.PENDING, to: OrderStatus.EXPIRED },
  { from: OrderStatus.CONFIRMED, to: OrderStatus.CANCELLED },
  { from: OrderStatus.CONFIRMED, to: OrderStatus.SHIPPING },
  { from: OrderStatus.SHIPPING, to: OrderStatus.DELIVERED },
];

export const FINAL_STATUSES: readonly OrderStatus[] = [
  OrderStatus.DELIVERED,
  OrderStatus.CANCELLED,
  OrderStatus.EXPIRED,
];

/** Whether an order paid this way may move from one status to another. */
export function canTransition(
  from: OrderStatus,
  to: OrderStatus,
  paymentMethod: PaymentMethod,
): boolean {
  return TRANSITIONS.some(
    (step) =>
      step.from === from &&
      step.to === to &&
      (step.only === undefined || step.only === paymentMethod),
  );
}

const ALL_STATUSES = new Set<string>(Object.values(OrderStatus));

/** Whether a value read from outside (an event, a message) is one of the statuses. */
export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && ALL_STATUSES.has(value);
}
