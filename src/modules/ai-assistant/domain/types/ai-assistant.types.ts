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

export const CUSTOMER_DELEGATION_SCOPES = [
  'catalog:read',
  'cart:write',
  'voucher:read',
  'address:read',
  'shipping:read',
  'order:read',
  'checkout:prepare',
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
