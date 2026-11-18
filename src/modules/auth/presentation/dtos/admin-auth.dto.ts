import {
  IsEmail,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { NormalizeEmail } from './normalize-email.js';

export class AdminLoginDto {
  @ApiProperty({
    example: 'superadmin@ecom.local',
    description: 'Admin/Staff email address',
  })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(254)
  @IsNotEmpty()
  email!: string;

  @ApiProperty({ example: 'AdminPassword123!', minLength: 8, maxLength: 128 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @IsNotEmpty()
  password!: string;
}

export class AdminAuthResponseDto {
  @ApiProperty({
    description: 'JWT Access Token with administrative privilege',
  })
  accessToken!: string;

  @ApiProperty({ description: 'Opaque Refresh Token' })
  refreshToken!: string;
}
