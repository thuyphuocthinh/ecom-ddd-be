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

export interface ICustomerCommercePort {
  getCart(userId: string): Promise<McpCartSummary>;
  addToCart(userId: string, skuId: string, quantity: number): Promise<unknown>;
  setCartItemQuantity(
    userId: string,
    skuId: string,
    quantity: number,
  ): Promise<unknown>;
  removeCartItem(userId: string, skuId: string): Promise<void>;
  listVouchers(userId: string): Promise<unknown[]>;
  findBestVoucherForCart(userId: string): Promise<McpBestVoucherResult>;
  previewVoucher(
    userId: string,
    code: string,
  ): Promise<McpVoucherPreviewResult>;
  listAddresses(userId: string): Promise<McpAddressSummary[]>;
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
  getOrderDetail(userId: string, orderId: string): Promise<McpOrderDetailView>;
  cancelMyOrder(userId: string, orderId: string): Promise<McpCancelOrderResult>;
  reorderFromOrder(userId: string, orderId: string): Promise<McpReorderResult>;
}
