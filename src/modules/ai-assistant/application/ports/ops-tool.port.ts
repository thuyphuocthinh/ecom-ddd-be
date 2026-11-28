export const OPS_TOOL_PORT = Symbol('OPS_TOOL_PORT');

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
}
