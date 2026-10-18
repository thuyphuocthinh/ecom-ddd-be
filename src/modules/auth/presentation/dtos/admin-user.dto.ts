import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { NumberedPaginationQueryDto } from '@/core/index.js';
import { UserRole, UserStatus } from '@prisma/client';

export class AdminListUsersQueryDto extends NumberedPaginationQueryDto {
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
    description: 'New role for the user (ADMIN, CUSTOMER)',
    example: UserRole.ADMIN,
  })
  @IsNotEmpty()
  @IsEnum(UserRole)
  role: UserRole;
}

export class AdminUserSummaryDto {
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

export class AdminUserAddressDto {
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

export class AdminUserRecentOrderDto {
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

export class AdminUserSessionDto {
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

export class AdminUserDetailDto {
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
