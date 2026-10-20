import type { IPaymentGateway } from '../../domain/index.js';
import type { PaymentsConfig } from '../../payments.config.js';
import { FakePaymentGateway } from './fake-payment.gateway.js';
import { PayosPaymentGateway } from './payos-payment.gateway.js';

/**
 * Picks the adapter named by `PAYMENT_GATEWAY` (validated at boot by `validateEnv`). A real
 * gateway is one more `case` here, with its own adapter class that passes the contract test.
 */
export function createPaymentGateway(config: PaymentsConfig): IPaymentGateway {
  switch (config.gateway) {
    case 'fake':
      return new FakePaymentGateway({
        secret: config.fakeWebhookSecret,
        toleranceSeconds: config.webhookToleranceSeconds,
      });
    case 'payos':
      return new PayosPaymentGateway({
        clientId: config.payosClientId,
        apiKey: config.payosApiKey,
        checksumKey: config.payosChecksumKey,
        returnUrl: config.payosReturnUrl,
        cancelUrl: config.payosCancelUrl,
      });
    default:
      throw new Error(`Unknown PAYMENT_GATEWAY "${config.gateway}"`);
  }
}
