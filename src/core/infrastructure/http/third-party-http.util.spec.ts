import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  sendThirdPartyRequest,
  ThirdPartyHttpError,
} from './third-party-http.util.js';

describe('third-party-http.util', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('performs successful GET request and returns typed parsed JSON', async () => {
    const mockData = { id: 123, status: 'ok' };
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(mockData), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const result = await sendThirdPartyRequest<{ id: number; status: string }>(
      'TestService',
      'https://api.example.com/data',
      { headers: { Authorization: 'Bearer token' } },
    );

    expect(result).toEqual(mockData);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.example.com/data',
      expect.objectContaining({
        method: 'GET',
        headers: { Authorization: 'Bearer token' },
      }),
    );
  });

  it('performs successful POST request with JSON body', async () => {
    const mockData = { orderCode: 999 };
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify(mockData), { status: 200 }),
      );

    const result = await sendThirdPartyRequest<{ orderCode: number }>(
      'TestService',
      'https://api.example.com/orders',
      {
        method: 'POST',
        headers: { 'X-Key': '123' },
        body: { amount: 50000 },
      },
    );

    expect(result).toEqual(mockData);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.example.com/orders',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Key': '123',
        },
        body: JSON.stringify({ amount: 50000 }),
      }),
    );
  });

  it('performs successful POST request with URLSearchParams form body', async () => {
    const mockData = { access_token: 'tok' };
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify(mockData), { status: 200 }),
      );

    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code: 'c1',
    });
    const result = await sendThirdPartyRequest<{ access_token: string }>(
      'OAuthService',
      'https://oauth.example.com/token',
      { method: 'POST', body: form },
    );

    expect(result).toEqual(mockData);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://oauth.example.com/token',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=authorization_code&code=c1',
      }),
    );
  });

  it('throws ThirdPartyHttpError with kind NETWORK on connection failure', async () => {
    globalThis.fetch = vi
      .fn()
      .mockRejectedValue(new Error('Connection refused'));

    await expect(
      sendThirdPartyRequest('PartnerAPI', 'https://api.example.com/ping'),
    ).rejects.toThrow(ThirdPartyHttpError);

    try {
      await sendThirdPartyRequest('PartnerAPI', 'https://api.example.com/ping');
    } catch (err) {
      const error = err as ThirdPartyHttpError;
      expect(error.kind).toBe('NETWORK');
      expect(error.message).toBe(
        'Failed to reach PartnerAPI: Connection refused',
      );
      expect(error.serviceName).toBe('PartnerAPI');
    }
  });

  it('throws ThirdPartyHttpError with kind SERVER_ERROR when HTTP status is >= 500', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        new Response('Internal Server Error', { status: 502 }),
      );

    await expect(
      sendThirdPartyRequest('PartnerAPI', 'https://api.example.com/ping'),
    ).rejects.toThrow(ThirdPartyHttpError);

    try {
      await sendThirdPartyRequest('PartnerAPI', 'https://api.example.com/ping');
    } catch (err) {
      const error = err as ThirdPartyHttpError;
      expect(error.kind).toBe('SERVER_ERROR');
      expect(error.statusCode).toBe(502);
      expect(error.message).toBe('PartnerAPI failed with HTTP 502');
    }
  });

  it('throws ThirdPartyHttpError with kind INVALID_JSON when response is not valid JSON', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        new Response('<html>Bad Gateway</html>', { status: 200 }),
      );

    try {
      await sendThirdPartyRequest('PartnerAPI', 'https://api.example.com/ping');
    } catch (err) {
      const error = err as ThirdPartyHttpError;
      expect(error.kind).toBe('INVALID_JSON');
      expect(error.message).toBe(
        'Failed to parse the PartnerAPI answer as JSON',
      );
    }
  });
});
