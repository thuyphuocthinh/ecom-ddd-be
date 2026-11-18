import type { UserId } from '@/core/index.js';
import type { UserRole, UserStatus } from '@prisma/client';

/**
 * What the admin user service takes in and gives back. The DTO classes in `presentation/dtos`
 * `implements` these, so the application layer never has to import from the presentation layer.
 */

export interface AdminUserFilter {
  page?: number;
  limit?: number;
  role?: UserRole;
  status?: UserStatus;
  /** Matches the user id, display name, email or phone */
  q?: string;
}

export interface AdminUserSummary {
  id: UserId | string;
  name: string;
  displayName: string | null;
  email: string;
  phone: string;
  role: UserRole;
  status: UserStatus;
  orderCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUserAddress {
  id: string;
  recipientName: string;
  phone: string;
  street: string;
  wardName: string;
  provinceName: string;
  isDefault: boolean;
}

export interface AdminUserRecentOrder {
  id: string;
  shortCode: string;
  total: number;
  status: string;
  createdAt: string;
}

export interface AdminUserSession {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface AdminUserDetail {
  id: UserId | string;
  name: string;
  displayName: string | null;
  avatarUrl: string | null;
  email: string;
  phone: string;
  role: UserRole;
  status: UserStatus;
  orderCount: number;
  totalSpent: number;
  addresses: AdminUserAddress[];
  recentOrders: AdminUserRecentOrder[];
  sessions: AdminUserSession[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminStaffSummary {
  id: UserId | string;
  name: string;
  displayName: string | null;
  email: string;
  phone: string;
  role: UserRole;
  roleName: string;
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AdminStaffDetail {
  id: UserId | string;
  name: string;
  displayName: string | null;
  avatarUrl: string | null;
  email: string;
  phone: string;
  role: UserRole;
  roleName: string;
  status: UserStatus;
  roles: Array<{ id: string; code: string; name: string }>;
  permissions: string[];
  sessions: AdminUserSession[];
  createdAt: string;
  updatedAt: string;
}
