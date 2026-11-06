import { createHash } from 'node:crypto';
import {
  ChargeStatus,
  GatewayRejected,
  GatewayUnavailable,
  InvalidWebhookPayload,
  InvalidWebhookSignature,
  WebhookReplyKind,
  type ChargeResult,
  type ChargeStatusResult,
  type CreateChargeInput,
  type IPaymentGateway,
  type RefundInput,
  type RefundResult,
  type WebhookNotice,
  type WebhookReply,
  type WebhookRequest,
} from '../../domain/ports/payment-gateway.port.js';
import {
  computeHmacSha256,
  sortObjToQueryStr,
  verifyTimingSafe,
} from './payos-crypto.util.js';

export interface PayosGatewayOptions {
  clientId: string;
  apiKey: string;
  checksumKey: string;
  /** Where PayOS sends the customer after paying and after cancelling (PayOS asks for both). */
  returnUrl: string;
  cancelUrl: string;
  baseUrl?: string;
  /** How long to wait for PayOS before giving up with `GatewayUnavailable`. */
  timeoutMs?: number;
}

/** What every PayOS answer looks like: `code` "00" is success, `data` is the content. */
interface PayosEnvelope<T> {
  code?: string;
  desc?: string;
  data?: T;
}

interface PayosPaymentRequest {
  qrCode?: string;
  checkoutUrl?: string;
}

interface PayosPaymentInfo {
  status?: string;
  amount?: number;
  amountPaid?: number;
}

const DEFAULT_BASE_URL = 'https://api-merchant.payos.vn';
const DEFAULT_TIMEOUT_MS = 10_000;
// PayOS gives the time of a transaction as Vietnam time ("2026-10-20 18:25:00"), without a zone
const PAYOS_LOCAL_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

/**
 * Derives a deterministic positive integer orderCode for PayOS from paymentId (UUIDv5).
 * PayOS requires orderCode <= 9007199254740991 (Number.MAX_SAFE_INTEGER, 53 bits).
 * We take the first 6 bytes (48 bits unsigned int) from SHA-256("payos:" + paymentId).
 * Range: 1 <= orderCode <= 281,474,976,710,655 (0 is mapped to 1).
 * Enforces 100% idempotent PayOS request creation per payment attempt (200Lab Bài 05).
 */
export function derivePayosOrderCode(paymentId: string): number {
  const hash = createHash('sha256').update(`payos:${paymentId}`).digest();
  const code = hash.readUIntBE(0, 6);
  return code === 0 ? 1 : code;
}

/**
 * Adapter for PayOS (VietQR). Uses the built-in `fetch` and `node:crypto`, no PayOS library.
 *
 * `createCharge` is deterministic and safe to repeat: every call for the same `paymentId`
 * uses the same `orderCode` derived via `derivePayosOrderCode` (200Lab Bài 05).
 */
export class PayosPaymentGateway implements IPaymentGateway {
  readonly name = 'payos';

  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(private readonly options: PayosGatewayOptions) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  deriveProviderRef(paymentId: string): string {
    return String(derivePayosOrderCode(paymentId));
  }

  async createCharge(input: CreateChargeInput): Promise<ChargeResult> {
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new GatewayRejected('the amount must be more than 0');
    }

    const orderCode = derivePayosOrderCode(input.paymentId);
    const amount = Math.round(input.amount);
    const description = `DH ${orderCode}`;
    const { returnUrl, cancelUrl, checksumKey } = this.options;

    // The text PayOS signs for a new payment request: these five fields, in this order
    const signature = computeHmacSha256(
      `amount=${amount}&cancelUrl=${cancelUrl}&description=${description}&orderCode=${orderCode}&returnUrl=${returnUrl}`,
      checksumKey,
    );

    const data = await this.call<PayosPaymentRequest>(
      'POST',
      '/v2/payment-requests',
      {
        orderCode,
        amount,
        description,
        cancelUrl,
        returnUrl,
        // Whole seconds since 1970: PayOS stops taking money for the request at that moment
        expiredAt: Math.floor(input.expiresAt.getTime() / 1000),
        signature,
      },
      'PayOS payment creation failed',
    );
    if (!data.qrCode) {
      throw new GatewayRejected('PayOS answered without a QR code');
    }

    return {
      providerRef: String(orderCode),
      qrCode: data.qrCode,
      payUrl: data.checkoutUrl ?? null,
    };
  }

  async queryCharge(providerRef: string): Promise<ChargeStatusResult> {
    const data = await this.call<PayosPaymentInfo>(
      'GET',
      `/v2/payment-requests/${encodeURIComponent(providerRef)}`,
      undefined,
      'Charge not found',
    );

    const rawStatus = data.status?.toUpperCase();
    const status =
      rawStatus === 'PAID'
        ? ChargeStatus.PAID
        : rawStatus === 'CANCELLED' || rawStatus === 'EXPIRED'
          ? ChargeStatus.FAILED
          : ChargeStatus.PENDING;

    const amount =
      status === ChargeStatus.PAID
        ? (data.amountPaid ?? data.amount ?? 0)
        : (data.amount ?? 0);

    return { status, amount };
  }

  /**
   * PayOS cannot send money back to a customer: its "cancel" call only closes a payment request
   * nobody has paid, and a paid one is refused. So a refund is always refused here. The payment
   * stays REFUND_PENDING (`RefundPaymentHandler` logs it as needing a look) and a person pays the
   * customer back by bank transfer.
   */
  async refund(input: RefundInput): Promise<RefundResult> {
    throw new GatewayRejected(
      `PayOS has no automatic refund: pay ${input.amount} back to the customer by hand (charge ${input.providerRef}, payment ${input.paymentId})`,
    );
  }

  verifyWebhook(request: WebhookRequest, now = new Date()): WebhookNotice {
    let payload: {
      code?: string;
      desc?: string;
      data?: Record<string, unknown>;
      signature?: string;
    };

    try {
      const text = request.rawBody.toString('utf8');
      payload = JSON.parse(text);
    } catch {
      throw new InvalidWebhookSignature(
        'Webhook body is malformed or tampered',
      );
    }

    if (!payload || typeof payload !== 'object') {
      throw new InvalidWebhookSignature('Invalid payload object');
    }

    const { data, signature } = payload;
    if (!signature || typeof signature !== 'string') {
      throw new InvalidWebhookSignature('Missing webhook signature');
    }
    if (!data || typeof data !== 'object') {
      throw new InvalidWebhookSignature('Missing webhook data');
    }

    const expectedSignature = computeHmacSha256(
      sortObjToQueryStr(data),
      this.options.checksumKey,
    );
    if (!verifyTimingSafe(expectedSignature, signature)) {
      throw new InvalidWebhookSignature('Webhook signature mismatch');
    }

    // `paymentLinkId` is another id (PayOS's own), so it is no stand-in for the order code
    const rawOrderCode = data.orderCode;
    if (rawOrderCode === undefined || rawOrderCode === null) {
      throw new InvalidWebhookPayload('Missing orderCode in webhook data');
    }
    const orderCode = String(rawOrderCode);

    const amount = Number(data.amount);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new InvalidWebhookPayload('amount is not a number');
    }

    const code = String(data.code ?? payload.code ?? '');

    return {
      eventId: String(data.reference ?? orderCode),
      providerRef: orderCode,
      status: code === '00' ? 'PAID' : 'FAILED',
      amount,
      occurredAt: this.timeOf(data.transactionDateTime) ?? now,
    };
  }

  webhookReply(kind: WebhookReplyKind): WebhookReply {
    switch (kind) {
      case WebhookReplyKind.RECEIVED:
        return {
          httpStatus: 200,
          body: { code: '00', message: 'Success' },
        };
      case WebhookReplyKind.INVALID_SIGNATURE:
      case WebhookReplyKind.BAD_REQUEST:
        return {
          httpStatus: 400,
          body: { code: '400', message: 'Bad request' },
        };
      case WebhookReplyKind.ERROR:
      default:
        return {
          httpStatus: 503,
          body: { code: '503', message: 'Temporary unavailable, please retry' },
        };
    }
  }

  // ── inside ────────────────────────────────────────────────────────────────

  /**
   * One call to PayOS and what it answered. `GatewayUnavailable` when PayOS cannot be reached, does
   * not answer in time, fails (5xx) or answers with something that is not JSON; `GatewayRejected`
   * (with PayOS's own words, or `fallbackReason`) when it answers but not with success.
   */
  private async call<T>(
    method: 'GET' | 'POST',
    path: string,
    body: object | undefined,
    fallbackReason: string,
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'x-client-id': this.options.clientId,
          'x-api-key': this.options.apiKey,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new GatewayUnavailable(
        `Failed to reach PayOS: ${(error as Error).message}`,
      );
    }
    if (response.status >= 500) {
      throw new GatewayUnavailable(`PayOS failed with HTTP ${response.status}`);
    }

    let envelope: PayosEnvelope<T>;
    try {
      envelope = (await response.json()) as PayosEnvelope<T>;
    } catch {
      throw new GatewayUnavailable('Failed to parse the PayOS answer as JSON');
    }
    if (envelope.code !== '00' || !envelope.data) {
      throw new GatewayRejected(envelope.desc ?? fallbackReason);
    }
    return envelope.data;
  }

  /** The time PayOS wrote (Vietnam time without a zone, or a full ISO time), or null when it is not one. */
  private timeOf(value: unknown): Date | null {
    if (typeof value !== 'string') return null;
    const parsed = new Date(
      PAYOS_LOCAL_TIME.test(value) ? `${value.replace(' ', 'T')}+07:00` : value,
    );
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
}
