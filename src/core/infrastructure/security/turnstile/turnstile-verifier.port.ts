export const TURNSTILE_VERIFIER = Symbol('TURNSTILE_VERIFIER');

export interface TurnstileVerifyInput {
  token: string;
  remoteIp?: string;
  expectedAction?: string;
}

export interface TurnstileVerifyResult {
  allowed: boolean;
  bypassed?: boolean;
  reason?: string;
  errorCodes?: string[];
}

/**
 * Port for verifying human-challenge tokens (e.g. Cloudflare Turnstile).
 */
export interface ITurnstileVerifier {
  verify(input: TurnstileVerifyInput): Promise<TurnstileVerifyResult>;
}
