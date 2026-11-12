import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ExecutionContext, ServiceUnavailableException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import type { TokenStore } from '../../infrastructure/redis/token/token.store.js';
import { DomainException, AuthErrorCodes } from '../../index.js';

const makeContext = (
  headers: Record<string, string> = {},
  request: Record<string, unknown> = {},
) => {
  const req = { headers, ...request } as any;
  return {
    switchToHttp: () => ({ getRequest: () => req }),
  } as ExecutionContext;
};

const isCode = (code: string) => (e: DomainException) =>
  e instanceof DomainException && e.code === code;

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let jwtService: { verifyAsync: ReturnType<typeof vi.fn> };
  let tokenStore: {
    isSessionRevoked: ReturnType<typeof vi.fn>;
    getTokenVersion: ReturnType<typeof vi.fn>;
  };

  const payload = {
    sub: 'user-1',
    role: 'CUSTOMER',
    ver: 2,
    sid: 'sid-1',
    exp: 9999999999,
  };
  const bearer = { authorization: 'Bearer valid.token.here' };

  beforeEach(() => {
    jwtService = { verifyAsync: vi.fn().mockResolvedValue(payload) };
    tokenStore = {
      isSessionRevoked: vi.fn().mockResolvedValue(false),
      getTokenVersion: vi.fn().mockResolvedValue(2),
    };
    guard = new JwtAuthGuard(
      jwtService as unknown as JwtService,
      tokenStore as unknown as TokenStore,
    );
  });

  it('throws UNAUTHORIZED_ACCESS when Authorization header and query token are both missing', async () => {
    await expect(guard.canActivate(makeContext({}))).rejects.toSatisfy(
      isCode(AuthErrorCodes.UNAUTHORIZED_ACCESS.code),
    );
  });

  it('authenticates successfully when token is passed via query param', async () => {
    const ctx = makeContext({}, { query: { token: 'valid.token.from.query' } });
    const result = await guard.canActivate(ctx);

    expect(result).toBe(true);
    expect(jwtService.verifyAsync).toHaveBeenCalledWith(
      'valid.token.from.query',
    );
  });

  it('throws UNAUTHORIZED_ACCESS when Authorization scheme is not Bearer', async () => {
    const ctx = makeContext({ authorization: 'Basic abc123' });
    await expect(guard.canActivate(ctx)).rejects.toSatisfy(
      isCode(AuthErrorCodes.UNAUTHORIZED_ACCESS.code),
    );
  });

  it('throws TOKEN_EXPIRED when jwt.verifyAsync throws expired error', async () => {
    const error = new Error('jwt expired');
    error.name = 'TokenExpiredError';
    jwtService.verifyAsync.mockRejectedValue(error);

    await expect(
      guard.canActivate(makeContext({ authorization: 'Bearer expired.token' })),
    ).rejects.toSatisfy(isCode(AuthErrorCodes.TOKEN_EXPIRED.code));
  });

  it('throws UNAUTHORIZED_ACCESS when jwt.verifyAsync throws invalid token error', async () => {
    const error = new Error('invalid signature');
    error.name = 'JsonWebTokenError';
    jwtService.verifyAsync.mockRejectedValue(error);

    await expect(
      guard.canActivate(makeContext({ authorization: 'Bearer invalid.token' })),
    ).rejects.toSatisfy(isCode(AuthErrorCodes.UNAUTHORIZED_ACCESS.code));
  });

  it('verifies the signature with the JwtModule-configured secret (no secret passed in)', async () => {
    await guard.canActivate(
      makeContext({ authorization: 'Bearer some.jwt.token' }),
    );

    expect(jwtService.verifyAsync).toHaveBeenCalledWith('some.jwt.token');
  });

  it('rejects a token without a session id (issued before sessions existed) and checks nothing else', async () => {
    jwtService.verifyAsync.mockResolvedValue({ ...payload, sid: undefined });

    await expect(guard.canActivate(makeContext(bearer))).rejects.toSatisfy(
      isCode(AuthErrorCodes.UNAUTHORIZED_ACCESS.code),
    );
    expect(tokenStore.isSessionRevoked).not.toHaveBeenCalled();
  });

  it("throws TOKEN_REVOKED when the token's session is flagged revoked", async () => {
    tokenStore.isSessionRevoked.mockResolvedValue(true);

    await expect(guard.canActivate(makeContext(bearer))).rejects.toSatisfy(
      isCode(AuthErrorCodes.TOKEN_REVOKED.code),
    );
    expect(tokenStore.isSessionRevoked).toHaveBeenCalledWith('sid-1');
  });

  it('throws UNAUTHORIZED_ACCESS when token version is stale (logout-all)', async () => {
    tokenStore.getTokenVersion.mockResolvedValue(3); // current 3, payload.ver 2 → stale

    await expect(guard.canActivate(makeContext(bearer))).rejects.toSatisfy(
      isCode(AuthErrorCodes.UNAUTHORIZED_ACCESS.code),
    );
  });

  it('attaches user (with the session id) to the request when the token is valid', async () => {
    const req = { headers: bearer } as any;
    const ctx = {
      switchToHttp: () => ({ getRequest: () => req }),
    } as ExecutionContext;

    await expect(guard.canActivate(ctx)).resolves.toBe(true);

    expect(req.user).toEqual({
      id: 'user-1',
      role: 'CUSTOMER',
      ver: 2,
      sid: 'sid-1',
    });
  });

  describe('Redis unavailable — fails closed instead of accepting a possibly-revoked token', () => {
    it('refuses with 503 when the session-revoked lookup fails', async () => {
      tokenStore.isSessionRevoked.mockRejectedValue(new Error('ECONNREFUSED'));

      await expect(
        guard.canActivate(makeContext(bearer)),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it('refuses with 503 when the token-version lookup fails', async () => {
      tokenStore.getTokenVersion.mockRejectedValue(new Error('ETIMEDOUT'));

      await expect(
        guard.canActivate(makeContext(bearer)),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it('does not attach a user to the request when it refuses', async () => {
      tokenStore.isSessionRevoked.mockRejectedValue(new Error('ECONNREFUSED'));
      const req = { headers: bearer } as any;
      const ctx = {
        switchToHttp: () => ({ getRequest: () => req }),
      } as ExecutionContext;

      await guard.canActivate(ctx).catch(() => undefined);

      expect(req.user).toBeUndefined();
    });
  });

  describe('AC-1: Fast-Path In-Memory Cache (Event-Loop Offloading)', () => {
    it('skips jwtService.verifyAsync and Redis calls on repeated requests with same token', async () => {
      const ctx1 = makeContext(bearer);
      const ok1 = await guard.canActivate(ctx1);
      expect(ok1).toBe(true);
      expect(jwtService.verifyAsync).toHaveBeenCalledTimes(1);
      expect(tokenStore.isSessionRevoked).toHaveBeenCalledTimes(1);
      expect(tokenStore.getTokenVersion).toHaveBeenCalledTimes(1);

      // 2nd request with exact same token: must hit L1 Fast Path in memory!
      const ctx2 = makeContext(bearer);
      const ok2 = await guard.canActivate(ctx2);
      expect(ok2).toBe(true);

      // Verify counts DID NOT INCREASE (0 crypto calls, 0 Redis calls!)
      expect(jwtService.verifyAsync).toHaveBeenCalledTimes(1);
      expect(tokenStore.isSessionRevoked).toHaveBeenCalledTimes(1);
      expect(tokenStore.getTokenVersion).toHaveBeenCalledTimes(1);
    });

    it('clearFastPath clears cached session and forces full verification on next request', async () => {
      await guard.canActivate(makeContext(bearer));
      expect(jwtService.verifyAsync).toHaveBeenCalledTimes(1);

      // Clear cache
      guard.clearFastPath();

      // Next request must re-verify
      await guard.canActivate(makeContext(bearer));
      expect(jwtService.verifyAsync).toHaveBeenCalledTimes(2);
    });
  });
});
