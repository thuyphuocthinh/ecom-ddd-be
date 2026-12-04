import { UserRole } from '@prisma/client';

export const NotificationScope = {
  CUSTOMER: 'CUSTOMER',
  ADMIN: 'ADMIN',
} as const;
export type NotificationScope =
  (typeof NotificationScope)[keyof typeof NotificationScope];

export const NotificationCategory = {
  ORDER: 'ORDER',
  SUPPORT: 'SUPPORT',
  VOUCHER: 'VOUCHER',
} as const;
export type NotificationCategory =
  (typeof NotificationCategory)[keyof typeof NotificationCategory];

export const ALL_NOTIFICATION_CATEGORIES = Object.values(
  NotificationCategory,
) as readonly NotificationCategory[];

export const NotificationTargetType = {
  ORDER: 'ORDER',
  SUPPORT_TICKET: 'SUPPORT_TICKET',
  VOUCHER: 'VOUCHER',
} as const;
export type NotificationTargetType =
  (typeof NotificationTargetType)[keyof typeof NotificationTargetType];

export const NotificationType = {
  // Orders & Payments
  ORDER_CREATED: 'ORDER_CREATED',
  ORDER_CONFIRMED: 'ORDER_CONFIRMED',
  ORDER_SHIPPING: 'ORDER_SHIPPING',
  ORDER_DELIVERED: 'ORDER_DELIVERED',
  ORDER_CANCELLED: 'ORDER_CANCELLED',
  ORDER_EXPIRED: 'ORDER_EXPIRED',
  PAYMENT_SUCCEEDED: 'PAYMENT_SUCCEEDED',
  PAYMENT_FAILED: 'PAYMENT_FAILED',
  PAYMENT_REFUNDED: 'PAYMENT_REFUNDED',

  // Support Tickets
  SUPPORT_TICKET_CREATED: 'SUPPORT_TICKET_CREATED',
  SUPPORT_CUSTOMER_REPLIED: 'SUPPORT_CUSTOMER_REPLIED',
  SUPPORT_STAFF_REPLIED: 'SUPPORT_STAFF_REPLIED',
  SUPPORT_TICKET_ASSIGNED: 'SUPPORT_TICKET_ASSIGNED',
  SUPPORT_TICKET_RESOLVED: 'SUPPORT_TICKET_RESOLVED',
  SUPPORT_TICKET_CLOSED: 'SUPPORT_TICKET_CLOSED',

  // Vouchers
  VOUCHER_PUBLISHED: 'VOUCHER_PUBLISHED',
} as const;
export type NotificationType =
  (typeof NotificationType)[keyof typeof NotificationType];

/** Mọi role nhân viên (trừ CUSTOMER) được phép truy cập /admin/notifications */
export const STAFF_NOTIFICATION_ROLES: readonly UserRole[] = Object.values(
  UserRole,
).filter((role) => role !== UserRole.CUSTOMER);
