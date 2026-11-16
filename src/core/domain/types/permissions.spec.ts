import { describe, it, expect } from 'vitest';
import { UserRole } from '@prisma/client';
import {
  Permission,
  ROLE_PERMISSIONS_MAP,
  hasPermission,
} from './permissions.js';

describe('Permissions & Role Matrix', () => {
  describe('SUPER_ADMIN and ADMIN (Backward Compatibility)', () => {
    it('grants SUPER_ADMIN access to any permission', () => {
      expect(hasPermission(UserRole.SUPER_ADMIN, Permission.ORDERS_READ)).toBe(
        true,
      );
      expect(
        hasPermission(UserRole.SUPER_ADMIN, Permission.ORDERS_CANCEL),
      ).toBe(true);
      expect(
        hasPermission(UserRole.SUPER_ADMIN, Permission.BACKUPS_CREATE),
      ).toBe(true);
      expect(
        hasPermission(UserRole.SUPER_ADMIN, Permission.USERS_ASSIGN_ROLE),
      ).toBe(true);
    });

    it('grants legacy ADMIN full super-admin access for 100% backward compatibility', () => {
      expect(hasPermission(UserRole.ADMIN, Permission.ORDERS_READ)).toBe(true);
      expect(hasPermission(UserRole.ADMIN, Permission.BACKUPS_CREATE)).toBe(
        true,
      );
    });
  });

  describe('WAREHOUSE_STAFF role', () => {
    it('allows inventory operations and read-only orders/products', () => {
      expect(
        hasPermission(UserRole.WAREHOUSE_STAFF, Permission.INVENTORY_READ),
      ).toBe(true);
      expect(
        hasPermission(UserRole.WAREHOUSE_STAFF, Permission.INVENTORY_ADJUST),
      ).toBe(true);
      expect(
        hasPermission(UserRole.WAREHOUSE_STAFF, Permission.PRODUCTS_READ),
      ).toBe(true);
      expect(
        hasPermission(UserRole.WAREHOUSE_STAFF, Permission.ORDERS_READ),
      ).toBe(true);
    });

    it('denies destructive catalog or financial actions', () => {
      expect(
        hasPermission(UserRole.WAREHOUSE_STAFF, Permission.ORDERS_CANCEL),
      ).toBe(false);
      expect(
        hasPermission(UserRole.WAREHOUSE_STAFF, Permission.PRODUCTS_DELETE),
      ).toBe(false);
      expect(
        hasPermission(UserRole.WAREHOUSE_STAFF, Permission.VOUCHERS_CREATE),
      ).toBe(false);
      expect(
        hasPermission(UserRole.WAREHOUSE_STAFF, Permission.USERS_ASSIGN_ROLE),
      ).toBe(false);
    });
  });

  describe('ORDER_PROCESSOR role', () => {
    it('allows reading orders and updating fulfillment status', () => {
      expect(
        hasPermission(UserRole.ORDER_PROCESSOR, Permission.ORDERS_READ),
      ).toBe(true);
      expect(
        hasPermission(
          UserRole.ORDER_PROCESSOR,
          Permission.ORDERS_UPDATE_STATUS,
        ),
      ).toBe(true);
      expect(
        hasPermission(UserRole.ORDER_PROCESSOR, Permission.INVENTORY_READ),
      ).toBe(true);
    });

    it('denies order cancellation and catalog modifications', () => {
      expect(
        hasPermission(UserRole.ORDER_PROCESSOR, Permission.ORDERS_CANCEL),
      ).toBe(false);
      expect(
        hasPermission(UserRole.ORDER_PROCESSOR, Permission.PRODUCTS_CREATE),
      ).toBe(false);
    });
  });

  describe('CUSTOMER_SUPPORT role', () => {
    it('allows read-only access for customer assistance', () => {
      expect(
        hasPermission(UserRole.CUSTOMER_SUPPORT, Permission.ORDERS_READ),
      ).toBe(true);
      expect(
        hasPermission(UserRole.CUSTOMER_SUPPORT, Permission.USERS_READ),
      ).toBe(true);
      expect(
        hasPermission(UserRole.CUSTOMER_SUPPORT, Permission.VOUCHERS_READ),
      ).toBe(true);
    });

    it('strictly forbids write or state transition actions', () => {
      expect(
        hasPermission(
          UserRole.CUSTOMER_SUPPORT,
          Permission.ORDERS_UPDATE_STATUS,
        ),
      ).toBe(false);
      expect(
        hasPermission(UserRole.CUSTOMER_SUPPORT, Permission.ORDERS_CANCEL),
      ).toBe(false);
      expect(
        hasPermission(UserRole.CUSTOMER_SUPPORT, Permission.USERS_SUSPEND),
      ).toBe(false);
    });
  });

  describe('CUSTOMER role', () => {
    it('has an empty administrative permission set', () => {
      expect(ROLE_PERMISSIONS_MAP[UserRole.CUSTOMER]).toEqual([]);
      expect(hasPermission(UserRole.CUSTOMER, Permission.ORDERS_READ)).toBe(
        false,
      );
      expect(hasPermission(UserRole.CUSTOMER, Permission.PRODUCTS_READ)).toBe(
        false,
      );
    });
  });

  describe('Edge cases and boundary values', () => {
    it('returns false for unrecognized roles or permissions', () => {
      expect(hasPermission('UNKNOWN_ROLE' as any, Permission.ORDERS_READ)).toBe(
        false,
      );
      expect(
        hasPermission(UserRole.CUSTOMER_SUPPORT, 'unknown:perm' as any),
      ).toBe(false);
    });
  });
});
