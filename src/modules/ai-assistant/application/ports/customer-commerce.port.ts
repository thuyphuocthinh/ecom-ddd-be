import type { CursorPageMeta } from '@/core/index.js';

export const CUSTOMER_COMMERCE_PORT = Symbol('CUSTOMER_COMMERCE_PORT');

export interface McpCartLineSummary {
  skuId: string;
  productId: string | null;
  productName: string | null;
  attributes: Record<string, string> | null;
  quantity: number;
  price: number | null;
  available: number | null;
  flags: string[];
}

export interface McpCartSummary {
  items: McpCartLineSummary[];
  subtotal: number;
  lineCount: number;
  quantityCount: number;
}

export interface McpAddressSummary {
  id: string;
  label: string | null;
  recipientName: string;
  phone: string;
  street: string;
  wardName: string;
  provinceName: string;
  isDefault: boolean;
}

export interface McpVoucherPreviewResult {
  code: string;
  name: string;
  discountType: string;
  discountAmount: number;
  subtotal: number;
  total: number;
}

export interface McpBestVoucherResult {
  cartSubtotal: number;
  bestVoucher: {
    code: string;
    name: string;
    discountType: string;
    discountAmount: number;
    estimatedTotal: number;
    endsAt: string;
  } | null;
  eligibleCount: number;
  totalChecked: number;
}

export interface McpOrderSummaryView {
  id: string;
  status: string;
  paymentMethod: string;
  total: number;
  itemCount: number;
  createdAt: string;
}

export interface McpOrderDetailView {
  id: string;
  status: string;
  paymentMethod: string;
  subtotal: number;
  discountAmount: number;
  shippingFee: number;
  total: number;
  voucherCode: string | null;
  shippingAddress: unknown;
  items: readonly unknown[];
  createdAt: string;
}

export interface McpCancelOrderResult {
  cancelled: true;
  orderId: string;
}

export interface McpReorderSkippedItem {
  skuId: string;
  productName: string;
  reason: string;
}

export interface McpReorderResult {
  orderId: string;
  addedCount: number;
  addedSkuIds: string[];
  skipped: McpReorderSkippedItem[];
}

export interface McpOrderPaymentSummaryView {
  id: string;
  orderId: string;
  status: string;
  amount: number;
  payUrl: string | null;
  hasQrCode: boolean;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface McpOrderReviewStatusResult {
  orderId: string;
  orderStatus: string;
  items: Array<{
    skuId: string;
    reviewed: boolean;
    review: {
      id: string;
      rating: number;
      comment: string | null;
      createdAt: string;
    } | null;
  }>;
}

export interface McpCustomerProfileView {
  id: string;
  displayName: string | null;
  email: string | null;
  role: string;
  createdAt: string;
}

export interface McpAddAddressInput {
  recipientName: string;
  phone: string;
  wardCode: string;
  street: string;
  label?: string | null;
  isDefault?: boolean;
}

export interface McpCustomerNotificationsResult {
  unreadCount: number;
  items: Array<{
    id: string;
    category: string;
    type: string;
    targetType: string;
    targetId: string;
    title: string;
    body: string;
    readAt: string | null;
    createdAt: string;
  }>;
  meta: CursorPageMeta;
}

export interface ICustomerCommercePort {
  getCart(userId: string): Promise<McpCartSummary>;
  addToCart(userId: string, skuId: string, quantity: number): Promise<unknown>;
  setCartItemQuantity(
    userId: string,
    skuId: string,
    quantity: number,
  ): Promise<unknown>;
  removeCartItem(userId: string, skuId: string): Promise<void>;
  clearCart(userId: string): Promise<{ cleared: true }>;
  listVouchers(userId: string): Promise<unknown[]>;
  findBestVoucherForCart(userId: string): Promise<McpBestVoucherResult>;
  previewVoucher(
    userId: string,
    code: string,
  ): Promise<McpVoucherPreviewResult>;
  listAddresses(userId: string): Promise<McpAddressSummary[]>;
  addMyAddress(
    userId: string,
    input: McpAddAddressInput,
  ): Promise<McpAddressSummary>;
  setDefaultAddress(
    userId: string,
    addressId: string,
  ): Promise<McpAddressSummary>;
  estimateShippingFee(params: {
    userId: string;
    addressId?: string;
    wardCode?: string;
    weightInGrams?: number;
  }): Promise<{ shippingFee: number }>;
  listOrders(params: {
    userId: string;
    limit: number;
    cursor?: string;
    status?: string;
  }): Promise<{ data: McpOrderSummaryView[]; meta: CursorPageMeta }>;
  getOrderCounts(userId: string): Promise<Record<string, number>>;
  getOrderDetail(userId: string, orderId: string): Promise<McpOrderDetailView>;
  listOrderPayments(
    userId: string,
    orderId: string,
  ): Promise<McpOrderPaymentSummaryView[]>;
  getOrderReviewStatus(
    userId: string,
    orderId: string,
  ): Promise<McpOrderReviewStatusResult>;
  cancelMyOrder(userId: string, orderId: string): Promise<McpCancelOrderResult>;
  reorderFromOrder(userId: string, orderId: string): Promise<McpReorderResult>;
  getMyProfile(userId: string): Promise<McpCustomerProfileView>;
  listMyNotifications(params: {
    userId: string;
    unreadOnly?: boolean;
    limit?: number;
    cursor?: string;
  }): Promise<McpCustomerNotificationsResult>;
}
