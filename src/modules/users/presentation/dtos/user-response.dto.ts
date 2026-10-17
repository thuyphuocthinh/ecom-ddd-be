import { ApiProperty } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';

export class UserResponseDto {
  @ApiProperty({ description: 'User ID' })
  id: string;

  @ApiProperty({ description: 'User role', enum: UserRole })
  role: UserRole;

  @ApiProperty({
    type: String,
    description: 'User display name',
    required: false,
    nullable: true,
  })
  displayName: string | null;

  @ApiProperty({
    type: String,
    description: 'User avatar URL',
    required: false,
    nullable: true,
  })
  avatarUrl: string | null;

  @ApiProperty({ description: 'Account creation time' })
  createdAt: Date;

  @ApiProperty({
    type: String,
    description: 'Email address of the account',
    nullable: true,
  })
  email: string | null;

  @ApiProperty({
    description: 'Whether the account can log in with a password',
  })
  hasPassword: boolean;

  @ApiProperty({ description: 'Whether a Google account is linked' })
  googleLinked: boolean;
}
