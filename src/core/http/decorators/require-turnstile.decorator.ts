import { SetMetadata } from '@nestjs/common';

export const REQUIRE_TURNSTILE_KEY = 'requireTurnstile';

export interface TurnstileOptions {
  /** Expected Turnstile widget action (e.g. 'login', 'register', 'forgot_password'). */
  action?: string;
}

/**
 * Requires a valid Cloudflare Turnstile token in the `X-Turnstile-Token` header.
 * Routes without this decorator pass through TurnstileGuard untouched.
 */
export const RequireTurnstile = (options: TurnstileOptions = {}) =>
  SetMetadata(REQUIRE_TURNSTILE_KEY, options);
