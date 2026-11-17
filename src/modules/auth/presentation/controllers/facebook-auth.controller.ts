import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { FacebookTokenDto, FacebookLoginResponseDto } from '../dtos/index.js';
import { FacebookLoginCommand } from '../../application/index.js';
import { ClientInfo, RateLimit, buildTTL } from '@/core/index.js';
import type { IClientInfo } from '@/core/index.js';

@ApiTags('Auth')
@Controller('auth/facebook')
export class FacebookAuthController {
  constructor(private readonly commandBus: CommandBus) {}

  @Post()
  @RateLimit({ limit: 10, window: buildTTL('MINUTE', 15) })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sign in (or sign up) with a Facebook User Access Token',
    description:
      'Send the `accessToken` that Facebook JavaScript SDK gives the page. A new person gets an account; a person whose Facebook account is linked is logged in; a person whose verified email matches gets Facebook linked automatically (and an email notice).',
  })
  @ApiResponse({ status: HttpStatus.OK, type: FacebookLoginResponseDto })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'The token is not acceptable or invalid (AUTH-014)',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'The account is linked to a different Facebook account (AUTH-016)',
  })
  @ApiResponse({
    status: HttpStatus.SERVICE_UNAVAILABLE,
    description:
      'Sign in with Facebook is not enabled (AUTH-018), or Meta Graph API could not be reached',
  })
  async login(
    @Body() dto: FacebookTokenDto,
    @ClientInfo() client: IClientInfo,
  ): Promise<FacebookLoginResponseDto> {
    return this.commandBus.execute(
      new FacebookLoginCommand(dto.accessToken, client),
    );
  }
}
