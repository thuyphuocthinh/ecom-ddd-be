import { UserRole } from '@prisma/client';

/**
 * Atomic permission identifiers following the convention: [resource]:[action]
 */
export const Permission = {
  // Orders
  ORDERS_READ: 'orders:read',
  ORDERS_UPDATE_STATUS: 'orders:update_status',
  ORDERS_CANCEL: 'orders:cancel',
  ORDERS_EXPORT: 'orders:export',

  // Catalog (Products & Categories)
  PRODUCTS_READ: 'products:read',
  PRODUCTS_CREATE: 'products:create',
  PRODUCTS_UPDATE: 'products:update',
  PRODUCTS_DELETE: 'products:delete',
  CATEGORIES_READ: 'categories:read',
  CATEGORIES_WRITE: 'categories:write',
  CATALOG_IMPORT: 'catalog:import',

  // Inventory
  INVENTORY_READ: 'inventory:read',
  INVENTORY_ADJUST: 'inventory:adjust',

  // Vouchers & Promotions
  VOUCHERS_READ: 'vouchers:read',
  VOUCHERS_CREATE: 'vouchers:create',
  VOUCHERS_UPDATE: 'vouchers:update',
  VOUCHERS_DELETE: 'vouchers:delete',

  // Users & Access Control
  USERS_READ: 'users:read',
  USERS_SUSPEND: 'users:suspend',
  USERS_ASSIGN_ROLE: 'users:assign_role',
  ROLES_READ: 'roles:read',
  ROLES_WRITE: 'roles:write',

  // System & Database Backups
  BACKUPS_READ: 'backups:read',
  BACKUPS_CREATE: 'backups:create',

  // Dashboard & Analytics
  DASHBOARD_READ: 'dashboard:read',

  // Knowledge Base (AI RAG)
  KNOWLEDGE_READ: 'knowledge:read',
  KNOWLEDGE_WRITE: 'knowledge:write',

  // Customer Support & Escalation Tickets
  SUPPORT_READ: 'support:read',
  SUPPORT_WRITE: 'support:write',
} as const;

export type Permission = (typeof Permission)[keyof typeof Permission];

const ALL_PERMISSIONS = Object.values(Permission) as readonly Permission[];

/**
 * Static Role-to-Permissions Mapping matrix.
 * Evaluated in-memory O(1) without touching database or Redis.
 */
export const ROLE_PERMISSIONS_MAP: Record<UserRole, readonly Permission[]> = {
  // Standard B2C Customer
  [UserRole.CUSTOMER]: [],

  // Legacy Admin: full super-admin access for 100% backward compatibility
  [UserRole.ADMIN]: ALL_PERMISSIONS,

  // Super Administrator: unrestricted platform control
  [UserRole.SUPER_ADMIN]: ALL_PERMISSIONS,

  // Operations Manager: end-to-end commerce operations
  [UserRole.OPS_MANAGER]: [
    Permission.ORDERS_READ,
    Permission.ORDERS_UPDATE_STATUS,
    Permission.ORDERS_CANCEL,
    Permission.ORDERS_EXPORT,
    Permission.PRODUCTS_READ,
    Permission.PRODUCTS_CREATE,
    Permission.PRODUCTS_UPDATE,
    Permission.CATEGORIES_READ,
    Permission.CATEGORIES_WRITE,
    Permission.INVENTORY_READ,
    Permission.INVENTORY_ADJUST,
    Permission.VOUCHERS_READ,
    Permission.VOUCHERS_CREATE,
    Permission.VOUCHERS_UPDATE,
    Permission.USERS_READ,
    Permission.DASHBOARD_READ,
    Permission.KNOWLEDGE_READ,
    Permission.KNOWLEDGE_WRITE,
    Permission.SUPPORT_READ,
    Permission.SUPPORT_WRITE,
  ],

  // Catalog Manager: product & category lifecycle
  [UserRole.CATALOG_MANAGER]: [
    Permission.PRODUCTS_READ,
    Permission.PRODUCTS_CREATE,
    Permission.PRODUCTS_UPDATE,
    Permission.PRODUCTS_DELETE,
    Permission.CATEGORIES_READ,
    Permission.CATEGORIES_WRITE,
    Permission.CATALOG_IMPORT,
  ],

  // Warehouse Staff: inventory tracking & order lookup
  [UserRole.WAREHOUSE_STAFF]: [
    Permission.INVENTORY_READ,
    Permission.INVENTORY_ADJUST,
    Permission.PRODUCTS_READ,
    Permission.ORDERS_READ,
  ],

  // Order Processor: fulfill and update order dispatch stages
  [UserRole.ORDER_PROCESSOR]: [
    Permission.ORDERS_READ,
    Permission.ORDERS_UPDATE_STATUS,
    Permission.INVENTORY_READ,
  ],

  // Marketing Specialist: vouchers and discounts
  [UserRole.MARKETING_STAFF]: [
    Permission.VOUCHERS_READ,
    Permission.VOUCHERS_CREATE,
    Permission.VOUCHERS_UPDATE,
    Permission.VOUCHERS_DELETE,
    Permission.PRODUCTS_READ,
    Permission.DASHBOARD_READ,
  ],

  // Customer Support: read-only customer & order assistance + escalation tickets
  [UserRole.CUSTOMER_SUPPORT]: [
    Permission.ORDERS_READ,
    Permission.USERS_READ,
    Permission.VOUCHERS_READ,
    Permission.PRODUCTS_READ,
    Permission.SUPPORT_READ,
    Permission.SUPPORT_WRITE,
  ],
};

/**
 * Checks whether a given role holds the requested permission in O(1).
 */
export function hasPermission(role: UserRole, permission: Permission): boolean {
  if (role === UserRole.SUPER_ADMIN || role === UserRole.ADMIN) {
    return true;
  }
  const permissions = ROLE_PERMISSIONS_MAP[role];
  return permissions ? permissions.includes(permission) : false;
}
