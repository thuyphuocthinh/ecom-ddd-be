import compression from 'compression';
import type { Request, Response } from 'express';

function headerContains(
  value: string | string[] | number | undefined,
  needle: string,
): boolean {
  if (value === undefined) return false;
  if (Array.isArray(value)) {
    return value.some((item) => item.toLowerCase().includes(needle));
  }
  return String(value).toLowerCase().includes(needle);
}

/**
 * Skip gzip compression/buffering for Server-Sent Events (SSE) streams and
 * responses marked `no-transform`, regardless of whether the client sent an
 * exact `Accept: text/event-stream` or a multi-type `Accept` header.
 */
export function shouldCompressResponse(req: Request, res: Response): boolean {
  if (req.headers['x-no-compression']) {
    return false;
  }
  if (headerContains(req.headers.accept, 'text/event-stream')) {
    return false;
  }
  if (headerContains(res.getHeader('content-type'), 'text/event-stream')) {
    return false;
  }
  if (headerContains(res.getHeader('cache-control'), 'no-transform')) {
    return false;
  }
  return compression.filter(req, res);
}
