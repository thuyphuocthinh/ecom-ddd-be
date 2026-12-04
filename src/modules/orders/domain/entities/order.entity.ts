import { OrderErrorCodes } from '@/core/index.js';
import { OrderDomainException } from '../exceptions/order.exception.js';
import {
  FINAL_STATUSES,
  OrderPaymentStatus,
  OrderStatus,
  PaymentMethod,
  canTransition,
} from '../order-status.js';
import { emptyTimeline, type OrderTimeline } from '../order-timeline.js';
import {
  computeTotal,
  deriveOrderId,
  fromCents,
  isValidIdempotencyKey,
  lineTotal,
  toCents,
} from '../services/order-identity.js';

/** The same limits inventory applies when it holds stock for an order. */
export const MAX_ORDER_ITEMS = 50;
export const MAX_QUANTITY_PER_ITEM = 1000;
/** The most the total column can hold: Decimal(12,2). */
export const MAX_ORDER_TOTAL = 9_999_999_999.99;

/** Where the order goes, as it was when the order was placed. */
export interface ShippingAddress {
  recipientName: string;
  phone: string;
  provinceCode: string;
  provinceName: string;
  wardCode: string;
  wardName: string;
  street: string;
  label: string | null;
  addressId?: string;
}

/** One line of an order, as it was when the order was placed. */
export interface OrderItem {
  skuId: string;
  productName: string;
  thumbnail: string | null;
  attributes: Record<string, string>;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  weightInGrams?: number;
}

export interface NewOrderItem {
  skuId: string;
  productName: string;
  thumbnail: string | null;
  attributes: Record<string, string>;
  unitPrice: number;
  quantity: number;
  weightInGrams?: number;
}

/** Domain Helper tính tổng khối lượng của danh sách items (mặc định 500g nếu chưa có) */
export function computeTotalWeight(
  items: readonly { weightInGrams?: number; quantity: number }[],
): number {
  return items.reduce(
    (sum, item) => sum + (item.weightInGrams ?? 500) * item.quantity,
    0,
  );
}

/** The voucher an order was placed with, once one of its uses has been taken for the order. */
export interface OrderVoucher {
  voucherId: string;
  code: string;
  /** What the voucher takes off the goods; the order's total is the goods minus this. */
  discountAmount: number;
}

/** Tóm tắt các lần giao dịch thanh toán gắn với đơn hàng (newest first). */
export interface OrderPaymentSnapshot {
  id: string;
  status: string;
  amount: number;
  createdAt: Date;
}

const refuse = (reason: string): never => {
  throw new OrderDomainException(OrderErrorCodes.DOMAIN_EXCEPTION, { reason });
};

/**
 * An order: a copy of what was bought (items, address, prices) taken when it was placed, plus
 * where it is in its life. Changing the status does NOT happen here: it is one conditional SQL
 * update in the repository (`WHERE status = <old status>`), so that when two things reach the same
 * order together (a cancel and an expiry) exactly one of them wins.
 */
export class Order {
  private constructor(
    public readonly id: string,
    public readonly userId: string,
    public readonly idempotencyKey: string,
    public readonly paymentMethod: PaymentMethod,
    public readonly status: OrderStatus,
    public readonly version: number,
    /** Cancelled after its stock was taken out of the warehouse, and the stock is not back yet. */
    public readonly stockReturnPending: boolean,
    public readonly total: number,
    public readonly shippingFee: number = 0,
    public readonly shippingAddress: ShippingAddress,
    public readonly items: readonly OrderItem[],
    /** Online: when the time to pay runs out (the stock hold expires then too). */
    public readonly expiresAt: Date,
    public readonly createdAt: Date,
    public readonly updatedAt: Date,
    /** When it reached each status (empty until it happens). */
    public readonly timeline: OrderTimeline = emptyTimeline(),
    /** The voucher this order used, if any; `total` is already net of its `discountAmount`. */
    public readonly voucherId: string | null = null,
    public readonly voucherCode: string | null = null,
    public readonly discountAmount: number = 0,
    /** Closed (cancelled or expired) and its use of the voucher is not given back yet. */
    public readonly voucherReturnPending: boolean = false,
    public readonly payments: readonly OrderPaymentSnapshot[] = [],
  ) {}

  /**
   * A new PENDING order. Its id comes from the user and the Idempotency-Key. Throws
   * `ORD-005` for a key that is not acceptable and `ORD-000` for anything else that is wrong (a
   * mistake in the caller: the items and the address come from checked data).
   */
  static create(params: {
    userId: string;
    idempotencyKey: string;
    paymentMethod: PaymentMethod;
    shippingAddress: ShippingAddress;
    items: ReadonlyArray<NewOrderItem>;
    expiresAt: Date;
    voucher?: OrderVoucher;
    shippingFee?: number;
    now?: Date;
  }): Order {
    if (!isValidIdempotencyKey(params.idempotencyKey)) {
      throw new OrderDomainException(OrderErrorCodes.INVALID_IDEMPOTENCY_KEY);
    }
    if (typeof params.userId !== 'string' || params.userId === '') {
      refuse('An order needs a user');
    }
    if (!Object.values(PaymentMethod).includes(params.paymentMethod)) {
      refuse('Unknown payment method');
    }
    if (params.items.length === 0) refuse('An order needs at least one item');
    if (params.items.length > MAX_ORDER_ITEMS) {
      refuse(`An order can have at most ${MAX_ORDER_ITEMS} items`);
    }
    if (
      new Set(params.items.map((i) => i.skuId)).size !== params.items.length
    ) {
      refuse('A SKU can appear only once in an order');
    }
    if (Number.isNaN(params.expiresAt.getTime())) refuse('Invalid expiry');

    const items: OrderItem[] = params.items.map((item) => {
      if (
        !Number.isInteger(item.quantity) ||
        item.quantity < 1 ||
        item.quantity > MAX_QUANTITY_PER_ITEM
      ) {
        refuse(
          `Quantity of ${item.skuId} must be a whole number from 1 to ${MAX_QUANTITY_PER_ITEM}`,
        );
      }
      if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
        refuse(`Price of ${item.skuId} cannot be negative`);
      }
      return {
        skuId: item.skuId,
        productName: item.productName,
        thumbnail: item.thumbnail,
        attributes: item.attributes,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        lineTotal: lineTotal(item.unitPrice, item.quantity),
        weightInGrams: item.weightInGrams ?? 500,
      };
    });

    const subtotal = computeTotal(items);
    if (subtotal > MAX_ORDER_TOTAL) refuse('The total is too large');

    const shippingFee = params.shippingFee ?? 0;
    if (!Number.isFinite(shippingFee) || shippingFee < 0) {
      refuse('Shipping fee cannot be negative');
    }

    // The total is what the customer pays: the goods minus the voucher's discount plus shipping fee
    const voucher = params.voucher;
    let total = subtotal;
    if (voucher) {
      if (
        !Number.isFinite(voucher.discountAmount) ||
        voucher.discountAmount <= 0
      ) {
        refuse('A voucher must take something off the order');
      }
      if (toCents(voucher.discountAmount) >= toCents(subtotal)) {
        refuse('A voucher cannot take off the whole order');
      }
      total = fromCents(toCents(subtotal) - toCents(voucher.discountAmount));
    }
    total = fromCents(toCents(total) + toCents(shippingFee));

    const now = params.now ?? new Date();
    return new Order(
      deriveOrderId(params.userId, params.idempotencyKey),
      params.userId,
      params.idempotencyKey,
      params.paymentMethod,
      OrderStatus.PENDING,
      1,
      false,
      total,
      shippingFee,
      params.shippingAddress,
      items,
      params.expiresAt,
      now,
      now,
      emptyTimeline(),
      voucher?.voucherId ?? null,
      voucher?.code ?? null,
      voucher?.discountAmount ?? 0,
      false,
    );
  }

  /** Rebuilds an order read from the database (nothing is checked again). */
  static restore(data: {
    id: string;
    userId: string;
    idempotencyKey: string;
    paymentMethod: PaymentMethod;
    status: OrderStatus;
    version: number;
    stockReturnPending: boolean;
    total: number;
    shippingFee?: number;
    shippingAddress: ShippingAddress;
    items: OrderItem[];
    expiresAt: Date;
    createdAt: Date;
    updatedAt: Date;
    timeline?: OrderTimeline;
    voucherId?: string | null;
    voucherCode?: string | null;
    discountAmount?: number;
    voucherReturnPending?: boolean;
    payments?: OrderPaymentSnapshot[];
  }): Order {
    return new Order(
      data.id,
      data.userId,
      data.idempotencyKey,
      data.paymentMethod,
      data.status,
      data.version,
      data.stockReturnPending,
      data.total,
      data.shippingFee ?? 0,
      data.shippingAddress,
      data.items,
      data.expiresAt,
      data.createdAt,
      data.updatedAt,
      data.timeline ?? emptyTimeline(),
      data.voucherId ?? null,
      data.voucherCode ?? null,
      data.discountAmount ?? 0,
      data.voucherReturnPending ?? false,
      data.payments ?? [],
    );
  }

  get isFinal(): boolean {
    return FINAL_STATUSES.includes(this.status);
  }

  /** Whether this order may move to `to` from where it is now. */
  canMoveTo(to: OrderStatus): boolean {
    return canTransition(this.status, to, this.paymentMethod);
  }

  /** Trạng thái thanh toán chuẩn hoá của đơn hàng — 1 nguồn sự thật duy nhất cho mọi API & UI. */
  get paymentStatus(): OrderPaymentStatus {
    const isClosed =
      this.status === OrderStatus.CANCELLED ||
      this.status === OrderStatus.EXPIRED;

    if (this.paymentMethod === PaymentMethod.COD) {
      if (this.status === OrderStatus.DELIVERED)
        return OrderPaymentStatus.COD_PAID;
      return isClosed
        ? OrderPaymentStatus.NOT_REQUIRED
        : OrderPaymentStatus.COD_UNPAID;
    }

    if (this.payments.some((p) => p.status === 'REFUNDED')) {
      return OrderPaymentStatus.REFUNDED;
    }
    if (this.payments.some((p) => p.status === 'REFUND_PENDING')) {
      return OrderPaymentStatus.REFUND_PENDING;
    }
    const hasPaid =
      this.payments.some((p) => p.status === 'SUCCEEDED') ||
      Boolean(this.timeline.confirmedAt);
    if (hasPaid) {
      return isClosed
        ? OrderPaymentStatus.REFUND_PENDING
        : OrderPaymentStatus.PAID;
    }
    return isClosed
      ? OrderPaymentStatus.NOT_REQUIRED
      : OrderPaymentStatus.UNPAID;
  }

  /** The goods before any voucher: what `total` is when no voucher was used. */
  get subtotal(): number {
    return fromCents(
      toCents(this.total) +
        toCents(this.discountAmount) -
        toCents(this.shippingFee),
    );
  }

  get itemCount(): number {
    return this.items.length;
  }

  /** Tổng khối lượng kiện hàng (gram) tính chuẩn từ toàn bộ items của đơn */
  get totalWeightInGrams(): number {
    return computeTotalWeight(this.items);
  }
}
