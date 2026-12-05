import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { CookieUtil } from '@/core/index.js';
import type { AuthClientContext } from '../../application/services/auth-client.types.js';
import { normalizeDeviceId } from '../../domain/index.js';

export const DEVICE_ID_HEADER = 'x-device-id';
export const DEVICE_ID_COOKIE = 'ecom_device_id';

/**
 * Resolves IP, User-Agent, and normalized customer deviceId from an HTTP request
 * without adding auth-specific device rules to `@/core/`.
 */
export function resolveAuthClientFromRequest(
  request: Request,
): AuthClientContext {
  const rawHeader = request.headers[DEVICE_ID_HEADER];
  const headerValue = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const cookieValue = CookieUtil.get(request.headers.cookie, DEVICE_ID_COOKIE);

  return {
    ip: request.ip ?? '',
    userAgent: request.headers['user-agent'] ?? '',
    deviceId: normalizeDeviceId(headerValue) ?? normalizeDeviceId(cookieValue),
  };
}

export const AuthClient = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthClientContext => {
    const request = ctx.switchToHttp().getRequest<Request>();
    return resolveAuthClientFromRequest(request);
  },
);
