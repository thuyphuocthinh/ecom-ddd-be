import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  CACHE,
  CookieUtil,
  RateLimit,
  StringUtil,
  buildTTL,
} from '@/core/index.js';
import {
  CompleteOAuthCallbackCommand,
  ExchangeOAuthCodeCommand,
  StartOAuthCommand,
  type AuthClientContext,
  type CompleteOAuthCallbackResult,
  type StartOAuthResult,
} from '../../application/index.js';
import { normalizeDeviceId } from '../../domain/index.js';
import {
  AuthClient,
  DEVICE_ID_COOKIE,
} from '../decorators/auth-client.decorator.js';
import {
  OAuthExchangeDto,
  OAuthExchangeResponseDto,
  OAuthProviderParamDto,
} from '../dtos/index.js';

const OAUTH_TX_COOKIE = 'oauth_tx';
const OAUTH_COOKIE_PATH = '/api/v1/auth/oauth';
const MAX_QUERY_LEN = 2048;

@ApiTags('Auth')
@Controller('auth/oauth')
export class OAuthController {
  constructor(private readonly commandBus: CommandBus) {}

  @Get(':provider')
  @RateLimit({ limit: 20, window: buildTTL('MINUTE', 15) })
  @ApiOperation({
    summary: 'Start OAuth 2.0 / OIDC login flow (Popup Mode)',
    description:
      'Creates a transient PKCE + state (+ OIDC nonce) transaction in Redis, sets an HttpOnly SameSite=Lax cookie, and redirects the popup to the provider authorization screen.',
  })
  @ApiResponse({
    status: HttpStatus.FOUND,
    description: 'Redirects to provider',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Unsupported OAuth provider (VAL-001)',
  })
  @ApiResponse({
    status: HttpStatus.SERVICE_UNAVAILABLE,
    description: 'Provider web OAuth is not configured (AUTH-018)',
  })
  async start(
    @Param() params: OAuthProviderParamDto,
    @Query('deviceId') rawDeviceId: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const deviceId =
      normalizeDeviceId(rawDeviceId) ??
      normalizeDeviceId(CookieUtil.get(req.headers.cookie, DEVICE_ID_COOKIE));
    const { authorizeUrl, txId } = await this.commandBus.execute<
      StartOAuthCommand,
      StartOAuthResult
    >(new StartOAuthCommand(params.provider, deviceId));

    res.setHeader('Cross-Origin-Opener-Policy', 'unsafe-none');
    res.cookie(OAUTH_TX_COOKIE, txId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.isSecureRequest(req),
      path: OAUTH_COOKIE_PATH,
      maxAge: CACHE.AUTH.SETTINGS.OAUTH_TX_TTL * 1000,
    });
    res.redirect(HttpStatus.FOUND, authorizeUrl);
  }

  @Get(':provider/callback')
  @RateLimit({ limit: 20, window: buildTTL('MINUTE', 15) })
  @ApiOperation({
    summary: 'Handle OAuth 2.0 / OIDC provider callback',
    description:
      'Validates state & cookie, exchanges authorization code server-to-server, resolves or creates the account, issues internal session tokens behind a one-time exchange code, and redirects the popup back to FE /auth/callback.',
  })
  @ApiResponse({
    status: HttpStatus.FOUND,
    description: 'Redirects popup to FE /auth/callback',
  })
  async callback(
    @Param() params: OAuthProviderParamDto,
    @Query('code') rawCode: unknown,
    @Query('state') rawState: unknown,
    @Query('error') rawError: unknown,
    @AuthClient() client: AuthClientContext,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const txId = CookieUtil.get(req.headers.cookie, OAUTH_TX_COOKIE);
    const { redirectUrl } = await this.commandBus.execute<
      CompleteOAuthCallbackCommand,
      CompleteOAuthCallbackResult
    >(
      new CompleteOAuthCallbackCommand(
        params.provider,
        StringUtil.boundedTrimmed(rawCode, MAX_QUERY_LEN),
        StringUtil.boundedTrimmed(rawState, MAX_QUERY_LEN),
        StringUtil.boundedTrimmed(rawError, MAX_QUERY_LEN),
        txId,
        client,
      ),
    );

    res.setHeader('Cross-Origin-Opener-Policy', 'unsafe-none');
    res.clearCookie(OAUTH_TX_COOKIE, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.isSecureRequest(req),
      path: OAUTH_COOKIE_PATH,
    });
    res.redirect(HttpStatus.FOUND, redirectUrl);
  }

  @Post('exchange')
  @RateLimit({ limit: 20, window: buildTTL('MINUTE', 15) })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Exchange a one-time OAuth handoff code for internal JWT tokens',
  })
  @ApiResponse({ status: HttpStatus.OK, type: OAuthExchangeResponseDto })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Invalid, expired, or already used exchange code (AUTH-014)',
  })
  async exchange(
    @Body() dto: OAuthExchangeDto,
  ): Promise<OAuthExchangeResponseDto> {
    return this.commandBus.execute(new ExchangeOAuthCodeCommand(dto.code));
  }

  private isSecureRequest(req: Request): boolean {
    return (
      req.secure ||
      req.headers['x-forwarded-proto'] === 'https' ||
      process.env.NODE_ENV === 'production'
    );
  }
}
