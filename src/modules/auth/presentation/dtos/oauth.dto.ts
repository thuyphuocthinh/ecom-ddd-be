import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { OAUTH_PROVIDERS, type OAuthProviderKey } from '../../domain/index.js';
import { AuthResponseDto } from './auth-response.dto.js';

export class OAuthProviderParamDto {
  @ApiProperty({
    enum: OAUTH_PROVIDERS,
    description: 'Social OAuth/OIDC provider key',
  })
  @IsString()
  @IsIn(OAUTH_PROVIDERS)
  provider!: OAuthProviderKey;
}

export class OAuthExchangeDto {
  @ApiProperty({
    description:
      'Short-lived single-use exchange code returned to FE /auth/callback',
    maxLength: 128,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  code!: string;
}

export class OAuthExchangeResponseDto extends AuthResponseDto {
  @ApiProperty({
    description: 'True when this sign-in created a new account',
  })
  isNewUser!: boolean;
}
