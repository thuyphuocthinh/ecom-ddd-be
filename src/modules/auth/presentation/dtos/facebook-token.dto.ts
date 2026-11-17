import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class FacebookTokenDto {
  @ApiProperty({
    description:
      'The User Access Token received from Facebook JavaScript SDK / Login Dialog',
    maxLength: 4096,
    example: 'EAABsbCS1iHgBA...',
  })
  @IsString()
  @MaxLength(4096)
  @IsNotEmpty()
  accessToken!: string;
}
