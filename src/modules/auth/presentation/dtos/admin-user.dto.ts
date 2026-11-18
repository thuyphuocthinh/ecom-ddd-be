import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { NumberedPaginationQueryDto } from '@/core/index.js';
import { UserRole, UserStatus } from '@prisma/client';
import type {
  AdminUserAddress,
  AdminUserDetail,
  AdminUserFilter,
  AdminUserRecentOrder,
  AdminUserSession,
  AdminUserSummary,
  AdminStaffSummary,
  AdminStaffDetail,
} from '../../application/admin-user.types.js';

export class AdminListUsersQueryDto
  extends NumberedPaginationQueryDto
  implements AdminUserFilter
{
  @ApiPropertyOptional({
    enum: UserRole,
    description: 'Filter by role (ADMIN, CUSTOMER)',
  })
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;

  @ApiPropertyOptional({
    enum: UserStatus,
    description: 'Filter by status (ACTIVE, SUSPENDED)',
  })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @ApiPropertyOptional({
    description: 'Search by user ID, display name, email or phone',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

export class AdminUpdateUserRoleDto {
  @ApiProperty({
    enum: UserRole,
    description: 'New role to assign to the user',
    example: UserRole.ORDER_PROCESSOR,
  })
  @IsNotEmpty()
  @IsEnum(UserRole)
  role: UserRole;
}

export class AdminUserSummaryDto implements AdminUserSummary {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  displayName: string | null;

  @ApiProperty()
  email: string;

  @ApiProperty()
  phone: string;

  @ApiProperty({ enum: UserRole })
  role: UserRole;

  @ApiProperty({ enum: UserStatus })
  status: UserStatus;

  @ApiProperty({ description: 'Total number of orders placed by this user' })
  orderCount: number;

  @ApiProperty({ description: 'ISO 8601 string' })
  createdAt: string;

  @ApiProperty({ description: 'ISO 8601 string' })
  updatedAt: string;
}

export class AdminUserAddressDto implements AdminUserAddress {
  @ApiProperty()
  id: string;

  @ApiProperty()
  recipientName: string;

  @ApiProperty()
  phone: string;

  @ApiProperty()
  street: string;

  @ApiProperty()
  wardName: string;

  @ApiProperty()
  provinceName: string;

  @ApiProperty()
  isDefault: boolean;
}

export class AdminUserRecentOrderDto implements AdminUserRecentOrder {
  @ApiProperty()
  id: string;

  @ApiProperty()
  shortCode: string;

  @ApiProperty({ description: 'Total amount as number' })
  total: number;

  @ApiProperty()
  status: string;

  @ApiProperty()
  createdAt: string;
}

export class AdminUserSessionDto implements AdminUserSession {
  @ApiProperty()
  id: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  userAgent: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  ipAddress: string | null;

  @ApiProperty()
  createdAt: string;

  @ApiProperty()
  expiresAt: string;
}

export class AdminUserDetailDto implements AdminUserDetail {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  displayName: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  avatarUrl: string | null;

  @ApiProperty()
  email: string;

  @ApiProperty()
  phone: string;

  @ApiProperty({ enum: UserRole })
  role: UserRole;

  @ApiProperty({ enum: UserStatus })
  status: UserStatus;

  @ApiProperty()
  orderCount: number;

  @ApiProperty({
    description: 'Total amount spent across all completed orders',
  })
  totalSpent: number;

  @ApiProperty({ type: [AdminUserAddressDto] })
  addresses: AdminUserAddressDto[];

  @ApiProperty({ type: [AdminUserRecentOrderDto] })
  recentOrders: AdminUserRecentOrderDto[];

  @ApiProperty({ type: [AdminUserSessionDto] })
  sessions: AdminUserSessionDto[];

  @ApiProperty()
  createdAt: string;

  @ApiProperty()
  updatedAt: string;
}

export class AdminRoleSummaryDto {
  @ApiProperty({ description: 'Mã định danh vai trò' })
  id: string;

  @ApiProperty({ description: 'Mã vai trò (UPPER_SNAKE_CASE)' })
  code: string;

  @ApiProperty({ description: 'Tên hiển thị vai trò' })
  name: string;
}

export class AdminMeResponseDto {
  @ApiProperty({ description: 'ID người dùng' })
  id: string;

  @ApiProperty({ description: 'Email tài khoản' })
  email: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Tên hiển thị',
  })
  displayName: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'URL ảnh đại diện',
  })
  avatarUrl: string | null;

  @ApiProperty({
    description: 'Danh sách vai trò được gán',
    type: [AdminRoleSummaryDto],
  })
  roles: AdminRoleSummaryDto[];

  @ApiProperty({
    description: 'Danh sách toàn bộ quyền hạt nhân gộp từ các vai trò',
    type: [String],
  })
  permissions: string[];
}

export class AdminStaffSummaryDto implements AdminStaffSummary {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  displayName: string | null;

  @ApiProperty()
  email: string;

  @ApiProperty()
  phone: string;

  @ApiProperty({ enum: UserRole })
  role: UserRole;

  @ApiProperty({ description: 'Tên hiển thị vai trò tiếng Việt' })
  roleName: string;

  @ApiProperty({ enum: UserStatus })
  status: UserStatus;

  @ApiProperty({ description: 'ISO 8601 string' })
  createdAt: string;

  @ApiProperty({ description: 'ISO 8601 string' })
  updatedAt: string;
}

export class AdminStaffDetailDto implements AdminStaffDetail {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  displayName: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  avatarUrl: string | null;

  @ApiProperty()
  email: string;

  @ApiProperty()
  phone: string;

  @ApiProperty({ enum: UserRole })
  role: UserRole;

  @ApiProperty()
  roleName: string;

  @ApiProperty({ enum: UserStatus })
  status: UserStatus;

  @ApiProperty({ type: [AdminRoleSummaryDto] })
  roles: AdminRoleSummaryDto[];

  @ApiProperty({ type: [String] })
  permissions: string[];

  @ApiProperty({ type: [AdminUserSessionDto] })
  sessions: AdminUserSessionDto[];

  @ApiProperty()
  createdAt: string;

  @ApiProperty()
  updatedAt: string;
}
