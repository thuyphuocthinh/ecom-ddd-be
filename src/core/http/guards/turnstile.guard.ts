import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { DomainException } from '../../domain/exceptions/domain.exception.js';
import { AuthErrorCodes } from '../../domain/exceptions/error-codes.js';
import {
  REQUIRE_TURNSTILE_KEY,
  type TurnstileOptions,
} from '../decorators/require-turnstile.decorator.js';
import {
  TURNSTILE_VERIFIER,
  type ITurnstileVerifier,
} from '../../infrastructure/security/turnstile/turnstile-verifier.port.js';

export const TURNSTILE_TOKEN_HEADER = 'x-turnstile-token';
const MAX_TURNSTILE_TOKEN_LENGTH = 2048;

/**
 * Global-but-inert guard enforcing @RequireTurnstile() on public auth routes.
 * Runs before interceptors/handlers so invalid bot requests fail fast before
 * touching Redis rate-limit buckets or expensive Argon2/SMTP work.
 */
@Injectable()
export class TurnstileGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly configService: ConfigService,
    @Inject(TURNSTILE_VERIFIER)
    private readonly verifier: ITurnstileVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.getAllAndOverride<
      TurnstileOptions | undefined
    >(REQUIRE_TURNSTILE_KEY, [context.getHandler(), context.getClass()]);

    if (!options) {
      return true;
    }

    if (this.configService.get<string>('TURNSTILE_ENABLED') !== 'true') {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const rawHeader = request.headers[TURNSTILE_TOKEN_HEADER];
    const token = typeof rawHeader === 'string' ? rawHeader.trim() : undefined;

    if (!token) {
      throw new DomainException(AuthErrorCodes.CAPTCHA_REQUIRED);
    }

    if (token.length > MAX_TURNSTILE_TOKEN_LENGTH) {
      throw new DomainException(AuthErrorCodes.CAPTCHA_FAILED);
    }

    const cfConnectingIp = request.headers['cf-connecting-ip'];
    const remoteIp =
      typeof cfConnectingIp === 'string' && cfConnectingIp.trim()
        ? cfConnectingIp.trim()
        : (request.ip ?? request.socket?.remoteAddress);

    const outcome = await this.verifier.verify({
      token,
      remoteIp,
      expectedAction: options.action,
    });

    if (!outcome.allowed) {
      throw new DomainException(AuthErrorCodes.CAPTCHA_FAILED);
    }

    return true;
  }
}
