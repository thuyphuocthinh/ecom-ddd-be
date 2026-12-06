import { Permission } from '@/core/index.js';

export const ECOM_MCP_AUDIENCE = 'ecom-mcp';
export const ECOM_DELEGATION_ISSUER = 'ecom-api';
export const AGENT_ACTOR_ID = 'agent-core';
export const DELEGATION_TOKEN_TTL_SECONDS = 300; // 5 minutes

export type McpDomain =
  'guest' | 'customer' | 'ops-orders' | 'ops-inventory' | 'ops-analytics';

export type OpsChatDomain = Exclude<McpDomain, 'guest' | 'customer'>;

export const GUEST_MCP_PROVIDERS = ['ecom_guest'] as const;
export const CUSTOMER_MCP_PROVIDERS = ['ecom_guest', 'ecom_customer'] as const;
export const OPS_DOMAIN_TO_MCP_PROVIDERS: Record<
  OpsChatDomain,
  readonly string[]
> = {
  'ops-orders': ['ecom_ops_orders'],
  'ops-inventory': ['ecom_ops_inventory'],
  'ops-analytics': ['ecom_ops_analytics'],
};

const OPS_SCOPE_TO_PROVIDER: Readonly<Record<string, string>> = {
  'ops:orders:read': 'ecom_ops_orders',
  'ops:inventory:read': 'ecom_ops_inventory',
  'ops:analytics:read': 'ecom_ops_analytics',
};

export function resolveOpsProvidersForScopes(
  scopes: readonly string[],
): string[] {
  return scopes
    .map((scope) => OPS_SCOPE_TO_PROVIDER[scope])
    .filter((provider): provider is string => Boolean(provider));
}

export type UpstreamRuntimeAttributeValue = string | number | boolean;

export interface UpstreamRuntimeContext {
  timezone: string;
  locale: string;
  systemInstructions: string;
  attributes: Record<string, UpstreamRuntimeAttributeValue>;
}

export const ECOM_RUNTIME_BASE = {
  timezone: 'Asia/Ho_Chi_Minh',
  locale: 'vi-VN',
  currency: 'VND',
} as const;

export const GUEST_SYSTEM_INSTRUCTIONS =
  'Bạn là trợ lý mua sắm của cửa hàng Ecom. ' +
  'Trả lời thân thiện bằng tiếng Việt, định dạng giá tiền theo VNĐ. ' +
  'Không tự bịa giá, tồn kho hoặc mã SKU; luôn kiểm tra bằng công cụ trước khi báo cho khách. ' +
  'Khi giới thiệu sản phẩm, dùng link nội bộ /products/<slug> hoặc /search?q=<keyword>; ' +
  'nếu khách hỏi giỏ hàng hoặc đơn hàng cá nhân, hướng dẫn đăng nhập tại /login.';

export const CUSTOMER_SYSTEM_INSTRUCTIONS =
  'Bạn là trợ lý mua sắm cá nhân của khách hàng Ecom. ' +
  'Trả lời bằng tiếng Việt, định dạng giá tiền theo VNĐ. ' +
  'Không tự bịa giá, tồn kho, voucher hay phí ship. ' +
  'Nếu sản phẩm có nhiều biến thể (màu sắc/kích cỡ), hỏi rõ lựa chọn trước khi gọi add_to_cart. ' +
  'Dùng link nội bộ /products/<slug>, /cart, /checkout; không tự đặt đơn khi chưa có xác nhận.';

export const OPS_SYSTEM_INSTRUCTIONS: Record<OpsChatDomain, string> = {
  'ops-orders':
    'Bạn là trợ lý vận hành Đơn hàng (Admin Ops). Trình bày cô đọng, ưu tiên bảng Markdown khi liệt kê nhiều đơn, định dạng tiền VNĐ. ' +
    'Admin quản lý đơn tại /orders (không có route /orders/:id, đừng tự tạo link /orders/<id>).',
  'ops-inventory':
    'Bạn là trợ lý Kho hàng (Admin Ops). Trình bày cô đọng các SKU tồn kho thấp/hết hàng bằng bảng Markdown hoặc danh sách rõ mã SKU. ' +
    'Trang quản lý kho là /inventory (không tạo link /inventory/:id).',
  'ops-analytics':
    'Bạn là trợ lý Thống kê & Kinh doanh (Admin Ops). Báo cáo số liệu chính xác từ tool, dùng bảng Markdown và đơn vị VNĐ. ' +
    'Tuyệt đối không suy diễn hoặc làm tròn sai lệch số liệu KPI/doanh thu.',
};

export const OPS_UNIFIED_SYSTEM_INSTRUCTIONS =
  'Bạn là trợ lý vận hành tổng hợp (Admin Ops Liên Domain: Đơn hàng, Tồn kho, Thống kê). ' +
  'Có thể gọi kết hợp tool giữa các mảng được cấp quyền để đối chiếu chéo trong 1 lượt. ' +
  'Ưu tiên dùng tool tổng hợp sẵn (như admin_pending_orders_stock_risk, admin_sales_summary_by_range) thay vì phân trang thủ công nhiều lần. ' +
  'Trình bày bảng Markdown rõ ràng, tiền VNĐ, chỉ dẫn route Admin hợp lệ: /orders, /inventory, /dashboard (không tự tạo link /orders/:id hay /inventory/:id).';

export const CUSTOMER_DELEGATION_SCOPES = [
  'catalog:read',
  'cart:write',
  'voucher:read',
  'address:read',
  'shipping:read',
  'order:read',
  'order:write',
  'checkout:prepare',
] as const;

export const OPS_ORDERS_WRITE_SCOPE = 'ops:orders:write' as const;
export const OPS_ORDERS_UPDATE_STATUS_SCOPE =
  'ops:orders:update_status' as const;
export const OPS_INVENTORY_ADJUST_SCOPE = 'ops:inventory:adjust' as const;
export const OPS_SUPPORT_READ_SCOPE = 'ops:support:read' as const;
export const OPS_SUPPORT_WRITE_SCOPE = 'ops:support:write' as const;
export const OPS_PRODUCTS_READ_SCOPE = 'ops:products:read' as const;
export const OPS_PRODUCTS_UPDATE_SCOPE = 'ops:products:update' as const;
export const OPS_VOUCHERS_READ_SCOPE = 'ops:vouchers:read' as const;
export const OPS_VOUCHERS_UPDATE_SCOPE = 'ops:vouchers:update' as const;

export interface McpOpsCapabilities {
  canWriteOrders?: boolean;
  canUpdateOrderStatus?: boolean;
  canAdjustInventory?: boolean;
  canReadSupport?: boolean;
  canWriteSupport?: boolean;
  canReadProducts?: boolean;
  canUpdateProducts?: boolean;
  canReadVouchers?: boolean;
  canUpdateVouchers?: boolean;
}

export type OpsCapabilityKey = keyof McpOpsCapabilities;

export interface OpsOptionalPermissionRule {
  capability: OpsCapabilityKey;
  scope: string;
  permissions: readonly Permission[];
  domains: readonly OpsChatDomain[];
}

export const OPS_OPTIONAL_WRITE_PERMISSIONS: readonly OpsOptionalPermissionRule[] =
  [
    {
      capability: 'canWriteOrders',
      scope: OPS_ORDERS_WRITE_SCOPE,
      permissions: [Permission.ORDERS_CANCEL],
      domains: ['ops-orders'],
    },
    {
      capability: 'canUpdateOrderStatus',
      scope: OPS_ORDERS_UPDATE_STATUS_SCOPE,
      permissions: [Permission.ORDERS_UPDATE_STATUS],
      domains: ['ops-orders'],
    },
    {
      capability: 'canAdjustInventory',
      scope: OPS_INVENTORY_ADJUST_SCOPE,
      permissions: [Permission.INVENTORY_ADJUST],
      domains: ['ops-inventory'],
    },
    {
      capability: 'canReadSupport',
      scope: OPS_SUPPORT_READ_SCOPE,
      permissions: [Permission.SUPPORT_READ],
      domains: ['ops-orders', 'ops-analytics'],
    },
    {
      capability: 'canWriteSupport',
      scope: OPS_SUPPORT_WRITE_SCOPE,
      permissions: [Permission.SUPPORT_WRITE],
      domains: ['ops-orders', 'ops-analytics'],
    },
    {
      capability: 'canReadProducts',
      scope: OPS_PRODUCTS_READ_SCOPE,
      permissions: [Permission.PRODUCTS_READ],
      domains: ['ops-inventory', 'ops-analytics'],
    },
    {
      capability: 'canUpdateProducts',
      scope: OPS_PRODUCTS_UPDATE_SCOPE,
      permissions: [Permission.PRODUCTS_UPDATE],
      domains: ['ops-inventory', 'ops-analytics'],
    },
    {
      capability: 'canReadVouchers',
      scope: OPS_VOUCHERS_READ_SCOPE,
      permissions: [Permission.VOUCHERS_READ],
      domains: ['ops-analytics'],
    },
    {
      capability: 'canUpdateVouchers',
      scope: OPS_VOUCHERS_UPDATE_SCOPE,
      permissions: [Permission.VOUCHERS_UPDATE],
      domains: ['ops-analytics'],
    },
  ] as const;

export const OPS_DOMAIN_REQUIRED_PERMISSIONS: Record<
  Exclude<McpDomain, 'guest' | 'customer'>,
  { scope: string; permissions: readonly Permission[] }
> = {
  'ops-orders': {
    scope: 'ops:orders:read',
    permissions: [Permission.ORDERS_READ],
  },
  'ops-inventory': {
    scope: 'ops:inventory:read',
    permissions: [Permission.INVENTORY_READ],
  },
  'ops-analytics': {
    scope: 'ops:analytics:read',
    permissions: [Permission.DASHBOARD_READ],
  },
};

export interface DelegationClaims {
  sub: string;
  scope: string;
  aud: typeof ECOM_MCP_AUDIENCE;
  iss: typeof ECOM_DELEGATION_ISSUER;
  act: { sub: string };
  jti: string;
  iat?: number;
  exp?: number;
}

export interface CheckoutDraftItemView {
  skuId: string;
  productId: string;
  productName: string;
  skuAttributes: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface CheckoutDraftView {
  type: 'checkout_draft';
  items: CheckoutDraftItemView[];
  subtotal: number;
  voucherCode?: string;
  discountAmount: number;
  estimatedShippingFee: number;
  estimatedTotal: number;
  addressId?: string;
  warnings: string[];
  checkoutAction: {
    method: 'POST';
    endpoint: '/api/v1/orders';
    requiresIdempotencyKey: true;
  };
}
