import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as argon2 from 'argon2';
import { AdminLoginHandler } from './admin-login.handler.js';
import { AdminLoginCommand } from './admin-login.command.js';
import type { IUserRepository } from '../../../users/domain/index.js';
import type { IRoleRepository } from '../../domain/repositories/role.repository.interface.js';
import { AuthErrorCodes } from '@/core/index.js';
import { CredentialProvider, UserRole } from '@prisma/client';
import type { SessionIssuer } from '../services/session-issuer.service.js';

const buildUser = (
  email: string,
  passwordHash: string | null,
  role: UserRole = UserRole.CUSTOMER,
) => ({
  id: 'user-123',
  role,
  status: 'ACTIVE',
  credentials: [
    {
      provider: CredentialProvider.EMAIL,
      identifier: email,
      secret: passwordHash,
    },
  ],
});

const CLIENT = { ip: '203.0.113.7', userAgent: 'Mozilla/5.0 Chrome/128.0' };
const TOKENS = {
  accessToken: 'signed.admin.token',
  refreshToken: 'opaque-admin-rt',
};

const login = (email: string, password: string, client = CLIENT) =>
  new AdminLoginCommand(email, password, client);

describe('AdminLoginHandler', () => {
  let handler: AdminLoginHandler;
  let userRepo: { findByCredential: ReturnType<typeof vi.fn> };
  let roleRepo: { findRolesByUserId: ReturnType<typeof vi.fn> };
  let sessionIssuer: { start: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    userRepo = { findByCredential: vi.fn() };
    roleRepo = { findRolesByUserId: vi.fn().mockResolvedValue([]) };
    sessionIssuer = { start: vi.fn().mockResolvedValue(TOKENS) };

    handler = new AdminLoginHandler(
      userRepo as unknown as IUserRepository,
      roleRepo as unknown as IRoleRepository,
      sessionIssuer as unknown as SessionIssuer,
    );
  });

  it('throws INVALID_CREDENTIALS when user is not found', async () => {
    userRepo.findByCredential.mockResolvedValue(null);

    const err = await handler
      .execute(login('noone@example.com', 'anypass'))
      .catch((e) => e);

    expect(err.code).toBe(AuthErrorCodes.INVALID_CREDENTIALS.code);
    expect(sessionIssuer.start).not.toHaveBeenCalled();
  });

  it('throws INVALID_CREDENTIALS when password is wrong', async () => {
    const hash = await argon2.hash('correctpass');
    userRepo.findByCredential.mockResolvedValue(
      buildUser('admin@ecom.local', hash, UserRole.ADMIN),
    );

    const err = await handler
      .execute(login('admin@ecom.local', 'wrongpass'))
      .catch((e) => e);

    expect(err.code).toBe(AuthErrorCodes.INVALID_CREDENTIALS.code);
    expect(sessionIssuer.start).not.toHaveBeenCalled();
  });

  it('throws FORBIDDEN_RESOURCE and NEVER issues token when account is a regular customer (Fail-fast)', async () => {
    const hash = await argon2.hash('correctpass');
    userRepo.findByCredential.mockResolvedValue(
      buildUser('customer@ecom.local', hash, UserRole.CUSTOMER),
    );
    roleRepo.findRolesByUserId.mockResolvedValue([]);

    const err = await handler
      .execute(login('customer@ecom.local', 'correctpass'))
      .catch((e) => e);

    expect(err.code).toBe(AuthErrorCodes.FORBIDDEN_RESOURCE.code);
    expect(err.message).toContain('administrative privileges');
    expect(sessionIssuer.start).not.toHaveBeenCalled();
  });

  it('successfully logs in when user has static staff role (e.g. SUPER_ADMIN, OPS_MANAGER)', async () => {
    const hash = await argon2.hash('correctpass');
    userRepo.findByCredential.mockResolvedValue(
      buildUser('superadmin@ecom.local', hash, UserRole.SUPER_ADMIN),
    );

    const result = await handler.execute(
      login('superadmin@ecom.local', 'correctpass'),
    );

    expect(result).toEqual(TOKENS);
    expect(sessionIssuer.start).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'user-123', role: UserRole.SUPER_ADMIN }),
      CLIENT,
    );
  });

  it('successfully logs in when user has dynamic staff role in user_roles table', async () => {
    const hash = await argon2.hash('correctpass');
    userRepo.findByCredential.mockResolvedValue(
      buildUser('staff@ecom.local', hash, UserRole.CUSTOMER),
    );
    roleRepo.findRolesByUserId.mockResolvedValue([
      { id: 'role-1', code: 'WAREHOUSE_STAFF', name: 'Thủ kho' },
    ]);

    const result = await handler.execute(
      login('staff@ecom.local', 'correctpass'),
    );

    expect(result).toEqual(TOKENS);
    expect(sessionIssuer.start).toHaveBeenCalled();
  });
});
