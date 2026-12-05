import type { OrderId, UserId, SkuCode } from '@/core/index.js';
import type { OrderStatus, PaymentMethod } from '../domain/index.js';

/**
 * What the admin order service takes in and gives back. The DTO classes in `presentation/dtos`
 * `implements` these, so the application layer never has to import from the presentation layer.
 */

export interface AdminOrderFilter {
  page?: number;
  limit?: number;
  status?: OrderStatus;
  paymentMethod?: PaymentMethod;
  /** ISO 8601 with a time zone */
  createdFrom?: string;
  /** ISO 8601 with a time zone */
  createdTo?: string;
  /** Matches the order id, the customer's name, email or phone */
  q?: string;
}

export interface AdminCancelOrder {
  reason?: string;
}

export interface AdminOrderItemSummary {
  /** The SKU code / identifier */
  sku: SkuCode | string;
  name: string;
  price: number;
  quantity: number;
}

export interface AdminOrderSummary {
  id: OrderId | string;
  shortCode: string;
  userId?: UserId | string;
  customerName: string;
  customerPhone: string;
  shippingAddress: string;
  items: AdminOrderItemSummary[];
  totalAmount: number;
  paymentMethod: PaymentMethod;
  status: OrderStatus;
  createdAt: string;
}

export interface AdminCustomerInfo {
  id: UserId | string;
  fullName: string;
  email: string;
  phone?: string;
}

export interface OrderItemView {
  skuId: SkuCode | string;
  productName: string;
  thumbnail: string | null;
  attributes: Record<string, string>;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface ShippingAddressView {
  recipientName: string;
  phone: string;
  provinceCode: string;
  provinceName: string;
  wardCode: string;
  wardName: string;
  street: string;
  label: string | null;
}

export interface OrderTimelineView {
  placedAt: Date;
  confirmedAt: Date | null;
  shippedAt: Date | null;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
  expiredAt: Date | null;
}

export interface ShipmentView {
  carrier: string;
  trackingCode: string;
  trackingUrl?: string | null;
  shippingFee: number;
  codAmount: number;
  weightInGrams: number;
  printToken?: string | null;
  printA5Url?: string | null;
  expectedDeliveryAt?: Date | null;
  dispatchedAt?: Date | null;
}

export interface AdminShipOrderPayload {
  weightInGrams?: number;
  length?: number;
  width?: number;
  height?: number;
  note?: string;
  requiredNote?: 'CHOXEMHANGKHONGTHU' | 'CHOTHUBANG' | 'KHONGCHOXEMHANG';
}

export interface AdminOrderDetail {
  id: OrderId | string;
  shortCode: string;
  userId: UserId | string;
  customer: AdminCustomerInfo;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  subtotal: number;
  discountAmount: number;
  shippingFee?: number;
  voucherCode: string | null;
  total: number;
  items: OrderItemView[];
  shippingAddress: ShippingAddressView;
  shipment?: ShipmentView | null;
  expiresAt: Date | null;
  timeline: OrderTimelineView;
  createdAt: Date;
  updatedAt: Date;
}
