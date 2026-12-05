import { describe, expect, it } from 'vitest';
import type { Request, Response } from 'express';
import { shouldCompressResponse } from './compression.filter.js';

function createReqRes(options: {
  reqHeaders?: Record<string, string | string[] | undefined>;
  resHeaders?: Record<string, string | string[] | undefined>;
}): { req: Request; res: Response } {
  const req = {
    headers: options.reqHeaders ?? {},
  } as unknown as Request;

  const resHeaders = new Map<string, string | string[] | undefined>();
  for (const [k, v] of Object.entries(options.resHeaders ?? {})) {
    resHeaders.set(k.toLowerCase(), v);
  }
  const res = {
    getHeader: (name: string) => resHeaders.get(name.toLowerCase()),
  } as unknown as Response;

  return { req, res };
}

describe('shouldCompressResponse', () => {
  it('skips compression when Accept header includes text/event-stream alongside other types', () => {
    const { req, res } = createReqRes({
      reqHeaders: { accept: 'application/json, text/event-stream' },
    });

    expect(shouldCompressResponse(req, res)).toBe(false);
  });

  it('skips compression when response Content-Type is text/event-stream even if Accept is */*', () => {
    const { req, res } = createReqRes({
      reqHeaders: { accept: '*/*' },
      resHeaders: { 'content-type': 'text/event-stream; charset=utf-8' },
    });

    expect(shouldCompressResponse(req, res)).toBe(false);
  });

  it('skips compression when Cache-Control includes no-transform', () => {
    const { req, res } = createReqRes({
      reqHeaders: { accept: 'application/json' },
      resHeaders: {
        'content-type': 'application/json',
        'cache-control': 'no-cache, no-transform',
      },
    });

    expect(shouldCompressResponse(req, res)).toBe(false);
  });

  it('skips compression when x-no-compression header is present', () => {
    const { req, res } = createReqRes({
      reqHeaders: { 'x-no-compression': '1' },
      resHeaders: { 'content-type': 'application/json' },
    });

    expect(shouldCompressResponse(req, res)).toBe(false);
  });

  it('allows compression for standard JSON responses', () => {
    const { req, res } = createReqRes({
      reqHeaders: { accept: 'application/json' },
      resHeaders: { 'content-type': 'application/json; charset=utf-8' },
    });

    expect(shouldCompressResponse(req, res)).toBe(true);
  });
});
