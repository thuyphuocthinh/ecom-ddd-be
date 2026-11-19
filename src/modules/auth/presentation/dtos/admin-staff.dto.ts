import { ApiProperty } from '@nestjs/swagger';
import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
  NotEquals,
} from 'class-validator';
import { UserRole } from '@prisma/client';
import { AdminStaffSummaryDto } from './admin-user.dto.js';

export class AdminCreateStaffDto {
  @ApiProperty({ example: 'staff.support@ecom.local' })
  @IsEmail({}, { message: 'Email không đúng định dạng' })
  @MaxLength(255)
  email!: string;

  @ApiProperty({ example: 'Nguyễn Văn A' })
  @IsNotEmpty({ message: 'Tên hiển thị không được để trống' })
  @IsString()
  @MaxLength(255)
  displayName!: string;

  @ApiProperty({
    enum: UserRole,
    description: '1 vai trò nội bộ duy nhất (khác CUSTOMER)',
    example: UserRole.CUSTOMER_SUPPORT,
  })
  @IsEnum(UserRole, { message: 'Vai trò không hợp lệ' })
  @NotEquals(UserRole.CUSTOMER, {
    message: 'Không thể tạo nhân sự với vai trò CUSTOMER',
  })
  role!: UserRole;
}

export class AdminCreateStaffResponseDto {
  @ApiProperty({ type: AdminStaffSummaryDto })
  staff!: AdminStaffSummaryDto;

  @ApiProperty({
    example: 'Kx8#mP2$qR5vTz4@',
    description:
      'Mật khẩu ngẫu nhiên được hệ thống tự sinh để Admin copy gửi nhân viên.',
  })
  temporaryPassword!: string;
}

export class AdminResetStaffPasswordDto {
  @ApiProperty({ example: 'NewPass#Secure2026!', minLength: 8 })
  @IsNotEmpty({ message: 'Mật khẩu mới không được để trống' })
  @MinLength(8, { message: 'Mật khẩu phải có tối thiểu 8 ký tự' })
  newPassword!: string;
}

export class AdminResetStaffPasswordResponseDto {
  @ApiProperty({ example: 'Reset mật khẩu nhân viên thành công' })
  message!: string;
}
