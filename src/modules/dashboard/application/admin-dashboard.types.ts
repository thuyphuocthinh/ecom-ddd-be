/**
 * What the admin dashboard service gives back. The DTO classes in `presentation/dtos` `implements`
 * these, so the application layer never has to import from the presentation layer.
 */

export interface RevenueKpi {
  total: number;
  trendPercent: number;
  trendUp: boolean;
  comparisonNote: string;
}

export interface OrdersKpi {
  total: number;
  pendingDispatch: number;
}

export interface ProductsKpi {
  totalProducts: number;
  totalSkus: number;
  draftCount: number;
}

export interface UsersKpi {
  totalCustomers: number;
  suspendedCount: number;
}

export interface AdminDashboardKpis {
  revenue: RevenueKpi;
  orders: OrdersKpi;
  products: ProductsKpi;
  users: UsersKpi;
}

export interface ChartDataPoint {
  label: string;
  /** Revenue of this day in the current period */
  current: number;
  /** Revenue of the same day of the period before */
  previous: number;
}

export interface TopProduct {
  id: string;
  name: string;
  category: string;
  soldCount: number;
  revenue: number;
}
