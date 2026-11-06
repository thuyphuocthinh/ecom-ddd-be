import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'crypto';
import {
  GatewayRejected,
  GatewayUnavailable,
  InvalidWebhookPayload,
  InvalidWebhookSignature,
  WebhookReplyKind,
  type WebhookNotice,
  type WebhookRequest,
} from '../../domain/index.js';
import {
  PayosPaymentGateway,
  derivePayosOrderCode,
  type PayosGatewayOptions,
} from './payos-payment.gateway.js';
import {
  paymentGatewayContract,
  type GatewayHarness,
} from './payment-gateway.contract.js';
import { computeHmacSha256, sortObjToQueryStr } from './payos-crypto.util.js';

const CLIENT_ID = 'test-client-id';
const API_KEY = 'test-api-key';
const CHECKSUM_KEY = 'test-checksum-key-at-least-32-chars';
const BASE_URL = 'https://api-merchant.payos.vn';
const OPTIONS: PayosGatewayOptions = {
  clientId: CLIENT_ID,
  apiKey: API_KEY,
  checksumKey: CHECKSUM_KEY,
  returnUrl: 'https://shop.test/checkout/success',
  cancelUrl: 'https://shop.test/checkout/cancel',
  baseUrl: BASE_URL,
};
const chargeInput = () => ({
  paymentId: randomUUID(),
  orderId: 'order-1',
  amount: 50000,
  expiresAt: new Date(Date.now() + 15 * 60_000),
});

interface MockCharge {
  orderCode: string;
  amount: number;
  status: 'PENDING' | 'PAID' | 'CANCELLED';
  collected?: number;
}

/**
 * In-memory Mock PayOS backend for contract tests and unit tests.
 */
class MockPayosService {
  readonly charges = new Map<string, MockCharge>();
  /** The bodies of the payment requests received, as PayOS saw them. */
  readonly requests: Record<string, unknown>[] = [];
  shouldFailNetwork = false;
  serverErrorStatus: number | null = null;

  reset() {
    this.charges.clear();
    this.requests.length = 0;
    this.shouldFailNetwork = false;
    this.serverErrorStatus = null;
  }

  handleFetch = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    if (this.shouldFailNetwork) {
      throw new Error('fetch failed: connection refused');
    }

    if (this.serverErrorStatus) {
      return new Response(
        JSON.stringify({ message: 'Internal Server Error' }),
        {
          status: this.serverErrorStatus,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    }

    const url = String(input);
    const method = init?.method ?? 'GET';

    // POST /v2/payment-requests
    if (url.endsWith('/v2/payment-requests') && method === 'POST') {
      const body = JSON.parse(init?.body as string);
      this.requests.push(body);
      const { orderCode, amount } = body;
      const key = String(orderCode);
      this.charges.set(key, {
        orderCode: key,
        amount,
        status: 'PENDING',
      });
      return new Response(
        JSON.stringify({
          code: '00',
          desc: 'success',
          data: {
            orderCode,
            amount,
            checkoutUrl: `https://pay.payos.vn/web/${orderCode}`,
            qrCode: '000201010212...',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    // POST /v2/payment-requests/{orderCode}/cancel
    if (
      url.includes('/v2/payment-requests/') &&
      url.endsWith('/cancel') &&
      method === 'POST'
    ) {
      const parts = url.split('/');
      const key = parts[parts.length - 2];
      const charge = this.charges.get(key);
      if (!charge) {
        return new Response(
          JSON.stringify({ code: '404', desc: 'Charge not found' }),
          { status: 404 },
        );
      }
      charge.status = 'CANCELLED';
      return new Response(
        JSON.stringify({
          code: '00',
          desc: 'success',
          data: { orderCode: key, status: 'CANCELLED' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    // GET /v2/payment-requests/{orderCode}
    if (url.includes('/v2/payment-requests/') && method === 'GET') {
      const parts = url.split('/');
      const key = parts[parts.length - 1];
      const charge = this.charges.get(key);
      if (!charge) {
        return new Response(
          JSON.stringify({ code: '404', desc: 'Charge not found' }),
          { status: 404, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          code: '00',
          desc: 'success',
          data: {
            orderCode: charge.orderCode,
            amount: charge.amount,
            amountPaid:
              charge.collected ??
              (charge.status === 'PAID' ? charge.amount : 0),
            status: charge.status,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response(JSON.stringify({ code: '404', desc: 'Not Found' }), {
      status: 404,
    });
  };
}

const mockPayos = new MockPayosService();

function createHarness(): GatewayHarness {
  const gateway = new PayosPaymentGateway(OPTIONS);

  return {
    gateway,
    payCharge: async (providerRef, collected) => {
      const charge = mockPayos.charges.get(providerRef);
      if (charge) {
        charge.status = 'PAID';
        charge.collected = collected ?? charge.amount;
      }
    },
    failCharge: async (providerRef) => {
      const charge = mockPayos.charges.get(providerRef);
      if (charge) {
        charge.status = 'CANCELLED';
      }
    },
    signNotice: (notice: WebhookNotice, now?: Date) => {
      const orderCode = notice.providerRef;
      const occurredAt = now ?? notice.occurredAt ?? new Date();
      const data: Record<string, unknown> = {
        orderCode,
        amount: notice.amount,
        description: 'Payment',
        accountNumber: '0123456789',
        reference: notice.eventId,
        transactionDateTime: occurredAt.toISOString(),
        currency: 'VND',
        paymentLinkId: `link-${notice.providerRef}`,
        code: notice.status === 'PAID' ? '00' : '01',
        desc: notice.status === 'PAID' ? 'success' : 'failed',
      };
      const canonical = sortObjToQueryStr(data);
      const signature = computeHmacSha256(canonical, CHECKSUM_KEY);

      const rawBody = Buffer.from(
        JSON.stringify({
          code: '00',
          desc: 'success',
          data,
          signature,
        }),
      );

      return {
        rawBody,
        headers: { 'content-type': 'application/json' },
        query: {},
      };
    },
    tamper: (request: WebhookRequest) => {
      const rawBody = Buffer.from(request.rawBody);
      rawBody[rawBody.length - 2] ^= 0x01;
      return {
        ...request,
        rawBody,
      };
    },
    unsign: (request: WebhookRequest) => {
      const parsed = JSON.parse(request.rawBody.toString('utf8'));
      delete parsed.signature;
      return {
        ...request,
        rawBody: Buffer.from(JSON.stringify(parsed)),
      };
    },
    replayWindow: false,
    canPayOtherAmount: true,
    // Safe to repeat: deterministic orderCode derived from paymentId (200Lab Bài 05)
    repeatGivesSameCharge: true,
    // PayOS cannot send money back; the payment waits for a person to pay the customer by hand
    canRefund: false,
    cleanup: () => {
      mockPayos.reset();
    },
  };
}

// ── IPaymentGateway contract test suite ─────────────────────────────────────
paymentGatewayContract('payos (mocked API)', () => {
  vi.stubGlobal('fetch', mockPayos.handleFetch);
  return createHarness();
});

// ── Dedicated Unit Tests for PayOS specifics ─────────────────────────────────
describe('PayosPaymentGateway', () => {
  let gateway: PayosPaymentGateway;

  beforeEach(() => {
    mockPayos.reset();
    vi.stubGlobal('fetch', mockPayos.handleFetch);
    gateway = new PayosPaymentGateway(OPTIONS);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('createCharge', () => {
    it('throws GatewayUnavailable when network error occurs', async () => {
      mockPayos.shouldFailNetwork = true;
      await expect(gateway.createCharge(chargeInput())).rejects.toBeInstanceOf(
        GatewayUnavailable,
      );
    });

    it('throws GatewayUnavailable when PayOS returns 500', async () => {
      mockPayos.serverErrorStatus = 500;
      await expect(gateway.createCharge(chargeInput())).rejects.toBeInstanceOf(
        GatewayUnavailable,
      );
    });

    it('returns the QR code, the payment page and the order code on success', async () => {
      const res = await gateway.createCharge(chargeInput());
      expect(res.providerRef).toMatch(/^\d+$/);
      expect(res.qrCode).toBe('000201010212...');
      expect(res.payUrl).toContain('https://pay.payos.vn/web/');
    });

    it('gives the payment page as null when PayOS sends none, as long as there is a QR code', async () => {
      vi.stubGlobal('fetch', async () =>
        Response.json({ code: '00', data: { qrCode: '0002...' } }),
      );
      await expect(gateway.createCharge(chargeInput())).resolves.toMatchObject({
        qrCode: '0002...',
        payUrl: null,
      });
    });

    it('refuses an answer without a QR code', async () => {
      vi.stubGlobal('fetch', async () =>
        Response.json({ code: '00', data: { checkoutUrl: 'https://pay/1' } }),
      );
      await expect(gateway.createCharge(chargeInput())).rejects.toBeInstanceOf(
        GatewayRejected,
      );
    });

    it('refuses with the words of PayOS when it does not say 00', async () => {
      vi.stubGlobal('fetch', async () =>
        Response.json({ code: '231', desc: 'Order code already exists' }),
      );
      await expect(gateway.createCharge(chargeInput())).rejects.toThrow(
        /Order code already exists/,
      );
    });

    it('asks PayOS to stop taking money when the time to pay is over, and signs what it sends', async () => {
      const input = chargeInput();
      await gateway.createCharge(input);

      const [sent] = mockPayos.requests;
      expect(sent.expiredAt).toBe(Math.floor(input.expiresAt.getTime() / 1000));
      expect(sent.orderCode).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
      expect(sent.signature).toBe(
        computeHmacSha256(
          `amount=50000&cancelUrl=${OPTIONS.cancelUrl}&description=${sent.description}&orderCode=${sent.orderCode}&returnUrl=${OPTIONS.returnUrl}`,
          CHECKSUM_KEY,
        ),
      );
    });

    it('does not wait for ever: a PayOS that does not answer is unavailable', async () => {
      vi.stubGlobal(
        'fetch',
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) =>
            init.signal?.addEventListener('abort', () =>
              reject(new Error('timed out')),
            ),
          ),
      );
      const slow = new PayosPaymentGateway({ ...OPTIONS, timeoutMs: 20 });

      await expect(slow.createCharge(chargeInput())).rejects.toBeInstanceOf(
        GatewayUnavailable,
      );
    });
  });

  describe('refund', () => {
    it('is always refused, and never calls PayOS (its cancel only closes a request nobody paid)', async () => {
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);

      await expect(
        gateway.refund({
          paymentId: randomUUID(),
          providerRef: '1760000000000123',
          amount: 50000,
        }),
      ).rejects.toThrow(/PayOS has no automatic refund: pay 50000 back/);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('verifyWebhook', () => {
    it('throws InvalidWebhookSignature on malformed JSON', () => {
      const req: WebhookRequest = {
        rawBody: Buffer.from('invalid-json'),
        headers: {},
        query: {},
      };
      expect(() => gateway.verifyWebhook(req)).toThrow(InvalidWebhookSignature);
    });

    it('throws InvalidWebhookPayload when payload is signed but missing orderCode', () => {
      const data = { amount: 150000, description: 'No order code' };
      const canonical = sortObjToQueryStr(data);
      const signature = computeHmacSha256(canonical, CHECKSUM_KEY);
      const req: WebhookRequest = {
        rawBody: Buffer.from(JSON.stringify({ code: '00', data, signature })),
        headers: {},
        query: {},
      };
      expect(() => gateway.verifyWebhook(req)).toThrow(InvalidWebhookPayload);
    });

    it('throws InvalidWebhookSignature when signature is missing', () => {
      const req: WebhookRequest = {
        rawBody: Buffer.from(JSON.stringify({ data: { orderCode: 123 } })),
        headers: {},
        query: {},
      };
      expect(() => gateway.verifyWebhook(req)).toThrow(InvalidWebhookSignature);
    });

    it('verifies a webhook that has fields PayOS sends as null (they are signed as empty)', () => {
      const data = {
        orderCode: 987654,
        amount: 150000,
        code: '00',
        reference: 'ref-987654',
        counterAccountBankId: null,
        virtualAccountNumber: null,
        transactionDateTime: '2026-10-20 18:25:00',
      };
      const signature = computeHmacSha256(
        'amount=150000&code=00&counterAccountBankId=&orderCode=987654&reference=ref-987654&transactionDateTime=2026-10-20 18:25:00&virtualAccountNumber=',
        CHECKSUM_KEY,
      );
      const req: WebhookRequest = {
        rawBody: Buffer.from(JSON.stringify({ code: '00', data, signature })),
        headers: {},
        query: {},
      };

      const notice = gateway.verifyWebhook(req);
      expect(notice.providerRef).toBe('987654');
      // 18:25 in Vietnam is 11:25 UTC
      expect(notice.occurredAt.toISOString()).toBe('2026-10-20T11:25:00.000Z');
    });

    it('does not take the payment link id for the order code', () => {
      const data = { paymentLinkId: 'abc123', amount: 1000, code: '00' };
      const req: WebhookRequest = {
        rawBody: Buffer.from(
          JSON.stringify({
            data,
            signature: computeHmacSha256(sortObjToQueryStr(data), CHECKSUM_KEY),
          }),
        ),
        headers: {},
        query: {},
      };
      expect(() => gateway.verifyWebhook(req)).toThrow(InvalidWebhookPayload);
    });

    it('verifies valid signature and parses notice accurately', () => {
      const data = {
        orderCode: 987654,
        amount: 150000,
        description: 'Order 987654',
        code: '00',
        reference: 'ref-987654',
        transactionDateTime: '2026-10-20T12:00:00.000Z',
      };
      const canonical = sortObjToQueryStr(data);
      const signature = computeHmacSha256(canonical, CHECKSUM_KEY);

      const req: WebhookRequest = {
        rawBody: Buffer.from(JSON.stringify({ code: '00', data, signature })),
        headers: {},
        query: {},
      };

      const notice = gateway.verifyWebhook(req);
      expect(notice.providerRef).toBe('987654');
      expect(notice.eventId).toBe('ref-987654');
      expect(notice.status).toBe('PAID');
      expect(notice.amount).toBe(150000);
      expect(notice.occurredAt.toISOString()).toBe('2026-10-20T12:00:00.000Z');
    });
  });

  describe('webhookReply', () => {
    it('returns 200 for RECEIVED', () => {
      expect(gateway.webhookReply(WebhookReplyKind.RECEIVED)).toEqual({
        httpStatus: 200,
        body: { code: '00', message: 'Success' },
      });
    });

    it('returns 400 for INVALID_SIGNATURE and BAD_REQUEST', () => {
      expect(
        gateway.webhookReply(WebhookReplyKind.INVALID_SIGNATURE).httpStatus,
      ).toBe(400);
      expect(
        gateway.webhookReply(WebhookReplyKind.BAD_REQUEST).httpStatus,
      ).toBe(400);
    });

    it('returns 503 for ERROR', () => {
      expect(gateway.webhookReply(WebhookReplyKind.ERROR).httpStatus).toBe(503);
    });
  });

  describe('derivePayosOrderCode and deriveProviderRef (200Lab Bài 05)', () => {
    it('is 100% deterministic: the same paymentId always yields the same orderCode', () => {
      const paymentId = randomUUID();
      const code1 = derivePayosOrderCode(paymentId);
      const code2 = derivePayosOrderCode(paymentId);
      expect(code1).toBe(code2);
      expect(code1).toBeGreaterThanOrEqual(1);
      expect(code1).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
    });

    it('stays strictly within safe 48-bit range for all inputs', () => {
      for (let i = 0; i < 100; i++) {
        const code = derivePayosOrderCode(randomUUID());
        expect(code).toBeGreaterThanOrEqual(1);
        expect(code).toBeLessThanOrEqual(281474976710655);
      }
    });

    it('gateway.deriveProviderRef returns the string form of derivePayosOrderCode', () => {
      const paymentId = randomUUID();
      const expected = String(derivePayosOrderCode(paymentId));
      expect(gateway.deriveProviderRef(paymentId)).toBe(expected);
    });
  });
});
