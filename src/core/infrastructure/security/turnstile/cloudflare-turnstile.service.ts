import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DomainException } from '../../../domain/exceptions/domain.exception.js';
import { AuthErrorCodes } from '../../../domain/exceptions/error-codes.js';
import {
  sendThirdPartyRequest,
  ThirdPartyHttpError,
} from '../../http/third-party-http.util.js';
import type {
  ITurnstileVerifier,
  TurnstileVerifyInput,
  TurnstileVerifyResult,
} from './turnstile-verifier.port.js';

const TURNSTILE_VERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TURNSTILE_TIMEOUT_MS = 3_000;

interface CloudflareSiteVerifyResponse {
  success: boolean;
  hostname?: string;
  action?: string;
  'error-codes'?: string[];
}

/**
 * Verifies Cloudflare Turnstile tokens via siteverify API.
 * Enforces optional hostname allowlist and action binding, and honors
 * TURNSTILE_FAIL_OPEN (default: true) when Cloudflare is unreachable.
 */
@Injectable()
export class CloudflareTurnstileService implements ITurnstileVerifier {
  private readonly logger = new Logger(CloudflareTurnstileService.name);

  constructor(private readonly configService: ConfigService) {}

  async verify(input: TurnstileVerifyInput): Promise<TurnstileVerifyResult> {
    const secret =
      this.configService.get<string>('TURNSTILE_SECRET_KEY')?.trim() ?? '';
    if (!secret) {
      throw new DomainException(
        AuthErrorCodes.CAPTCHA_UNAVAILABLE,
        'Turnstile secret key is not configured',
      );
    }

    const body = new URLSearchParams({
      secret,
      response: input.token,
    });
    if (input.remoteIp) {
      body.set('remoteip', input.remoteIp);
    }

    let response: CloudflareSiteVerifyResponse;
    try {
      response = await sendThirdPartyRequest<CloudflareSiteVerifyResponse>(
        'CloudflareTurnstile',
        TURNSTILE_VERIFY_URL,
        {
          method: 'POST',
          body,
          timeoutMs: TURNSTILE_TIMEOUT_MS,
        },
      );
    } catch (error: unknown) {
      return this.handleUpstreamFailure(error);
    }

    if (!response.success) {
      return {
        allowed: false,
        reason: 'verification_failed',
        errorCodes: response['error-codes'],
      };
    }

    if (!this.isAllowedHostname(response.hostname)) {
      this.logger.warn(
        `Turnstile rejected unexpected hostname: ${response.hostname ?? 'unknown'}`,
      );
      return { allowed: false, reason: 'hostname_mismatch' };
    }

    if (
      input.expectedAction &&
      response.action &&
      response.action !== input.expectedAction
    ) {
      this.logger.warn(
        `Turnstile rejected action mismatch: expected=${input.expectedAction}, actual=${response.action}`,
      );
      return { allowed: false, reason: 'action_mismatch' };
    }

    return { allowed: true };
  }

  private isAllowedHostname(hostname?: string): boolean {
    const raw =
      this.configService.get<string>('TURNSTILE_ALLOWED_HOSTNAMES')?.trim() ??
      '';
    if (!raw) return true;

    const allowed = new Set(
      raw
        .split(',')
        .map((h) => h.trim().toLowerCase())
        .filter(Boolean),
    );
    if (allowed.size === 0) return true;
    return Boolean(hostname && allowed.has(hostname.trim().toLowerCase()));
  }

  private handleUpstreamFailure(error: unknown): TurnstileVerifyResult {
    const failOpen =
      this.configService.get<string>('TURNSTILE_FAIL_OPEN')?.trim() !== 'false';
    const message =
      error instanceof ThirdPartyHttpError
        ? `${error.kind}: ${error.message}`
        : error instanceof Error
          ? error.message
          : 'Unknown error';

    if (failOpen) {
      this.logger.warn(
        `Turnstile siteverify unavailable (${message}); failing open to Redis rate limiter`,
      );
      return { allowed: true, bypassed: true, reason: 'upstream_fail_open' };
    }

    this.logger.error(`Turnstile siteverify unavailable (${message})`);
    throw new DomainException(AuthErrorCodes.CAPTCHA_UNAVAILABLE);
  }
}
