export const OPS_TOOL_PORT = Symbol('OPS_TOOL_PORT');

export interface OpsPendingOrderStockRiskItem {
  skuId: string;
  skuCode: string;
  productName: string;
  available: number;
  onHand: number;
  reserved: number;
  pendingQty: number;
  isLowStock: boolean;
  affectedOrderIds: string[];
}

export interface OpsPendingOrderStockRiskResult {
  checkedOrderItems: number;
  atRiskSkus: OpsPendingOrderStockRiskItem[];
}

export interface IOpsToolPort {
  listOrders(params: {
    page: number;
    limit: number;
    status?: string;
    paymentMethod?: string;
    q?: string;
  }): Promise<unknown>;
  getOrderDetail(orderId: string): Promise<unknown>;
  getOrderCounts(): Promise<Record<string, number>>;
  listInventory(params: {
    page: number;
    limit: number;
    status?: string;
    q?: string;
  }): Promise<unknown>;
  getInventoryStats(): Promise<unknown>;
  getDashboardKpis(rangeDays: number): Promise<unknown>;
  getRevenueChart(rangeDays: number): Promise<unknown>;
  getTopProducts(limit: number): Promise<unknown>;
  getPendingOrdersStockRisk(
    limit?: number,
  ): Promise<OpsPendingOrderStockRiskResult>;
  getSalesSummaryByRange(params: {
    fromDate: string;
    toDate: string;
  }): Promise<unknown>;
  cancelOrder(
    orderId: string,
    reason?: string,
  ): Promise<{ cancelled: true; orderId: string }>;
  shipOrder(
    orderId: string,
    payload?: {
      weightInGrams?: number;
      length?: number;
      width?: number;
      height?: number;
      note?: string;
      requiredNote?: 'CHOXEMHANGKHONGTHU' | 'CHOTHUBANG' | 'KHONGCHOXEMHANG';
    },
  ): Promise<unknown>;
  deliverOrder(orderId: string): Promise<unknown>;
  adjustInventoryStock(skuId: string, totalStock: number): Promise<unknown>;
  listProducts(params: {
    limit?: number;
    cursor?: string;
    categoryId?: string;
    search?: string;
    status?: string;
  }): Promise<unknown>;
  getProductCounts(): Promise<unknown>;
  getProductDetail(productId: string): Promise<unknown>;
  setProductPublish(productId: string, published: boolean): Promise<unknown>;
  listVouchers(params: {
    page?: number;
    limit?: number;
    status?: string;
    search?: string;
  }): Promise<unknown>;
  getVoucherKpis(): Promise<unknown>;
  toggleVoucherStatus(voucherId: string, active: boolean): Promise<unknown>;
}
