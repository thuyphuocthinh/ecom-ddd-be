import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TurnstileGuard } from '../../../http/guards/turnstile.guard.js';
import { CloudflareTurnstileService } from './cloudflare-turnstile.service.js';
import { TURNSTILE_VERIFIER } from './turnstile-verifier.port.js';

/**
 * Global Turnstile verification module.
 * Registers TurnstileGuard as an inert APP_GUARD that activates only on @RequireTurnstile() routes.
 */
@Global()
@Module({
  providers: [
    CloudflareTurnstileService,
    { provide: TURNSTILE_VERIFIER, useExisting: CloudflareTurnstileService },
    { provide: APP_GUARD, useClass: TurnstileGuard },
  ],
  exports: [TURNSTILE_VERIFIER, CloudflareTurnstileService],
})
export class TurnstileModule {}
