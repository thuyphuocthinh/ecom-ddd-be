export interface ThirdPartyRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
}

export class ThirdPartyHttpError extends Error {
  constructor(
    public readonly serviceName: string,
    public readonly kind:
      'NETWORK' | 'TIMEOUT' | 'SERVER_ERROR' | 'INVALID_JSON',
    message: string,
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = 'ThirdPartyHttpError';
  }
}

/**
 * Universal third-party HTTP caller for external services (PayOS, GHN, etc.).
 * Handles:
 *  - AbortSignal timeout
 *  - Network error capture with service name
 *  - Server error status (>= 500)
 *  - Safe JSON parsing
 */
export async function sendThirdPartyRequest<TResponse>(
  serviceName: string,
  url: string,
  options: ThirdPartyRequestOptions = {},
): Promise<TResponse> {
  const { method = 'GET', headers = {}, body, timeoutMs = 10_000 } = options;

  let response: Response;
  try {
    const isForm = body instanceof URLSearchParams;
    const serializedBody =
      body === undefined
        ? undefined
        : isForm
          ? body.toString()
          : JSON.stringify(body);
    const defaultContentType = isForm
      ? 'application/x-www-form-urlencoded'
      : 'application/json';

    response = await fetch(url, {
      method,
      headers: {
        ...(body ? { 'Content-Type': defaultContentType } : {}),
        ...headers,
      },
      ...(serializedBody !== undefined ? { body: serializedBody } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const isTimeout = (error as Error).name === 'TimeoutError';
    throw new ThirdPartyHttpError(
      serviceName,
      isTimeout ? 'TIMEOUT' : 'NETWORK',
      `Failed to reach ${serviceName}: ${(error as Error).message}`,
    );
  }

  if (response.status >= 500) {
    throw new ThirdPartyHttpError(
      serviceName,
      'SERVER_ERROR',
      `${serviceName} failed with HTTP ${response.status}`,
      response.status,
    );
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new ThirdPartyHttpError(
      serviceName,
      'INVALID_JSON',
      `Failed to parse the ${serviceName} answer as JSON`,
      response.status,
    );
  }

  return data as TResponse;
}
