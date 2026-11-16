import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthErrorCodes, UserErrorCodes } from '@/core/index.js';
import { UpdateUserRoleHandler } from './update-user-role.handler.js';
import { UpdateUserRoleCommand } from './update-user-role.command.js';
import type { IUserRepository } from '../../../users/domain/index.js';
import type { TokenStore } from '../../infrastructure/index.js';

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'resolved',
    (e: any) => e.code ?? e.constructor.name,
  );

describe('UpdateUserRoleHandler', () => {
  let handler: UpdateUserRoleHandler;
  let calls: string[];
  let userRepo: {
    setRole: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
  };
  let tokenStore: { bumpTokenVersion: ReturnType<typeof vi.fn> };
  const run = (userId: string, role: UserRole, actorId = 'admin-1') =>
    handler.execute(new UpdateUserRoleCommand(userId, role, actorId));

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    calls = [];
    userRepo = {
      setRole: vi.fn().mockImplementation(async () => {
        calls.push('write role');
        return true;
      }),
      findById: vi.fn().mockImplementation(async (id: string) => {
        if (id === 'admin-1')
          return { id: 'admin-1', role: UserRole.SUPER_ADMIN };
        return { id: 'user-9', role: UserRole.CUSTOMER };
      }),
    };
    tokenStore = {
      bumpTokenVersion: vi.fn().mockImplementation(async () => {
        calls.push('bump version');
      }),
    };
    handler = new UpdateUserRoleHandler(
      userRepo as unknown as IUserRepository,
      tokenStore as unknown as TokenStore,
    );
  });

  describe('assigning business roles', () => {
    it('saves the new role and increments the token version in Redis', async () => {
      await run('user-9', UserRole.WAREHOUSE_STAFF);

      expect(userRepo.setRole).toHaveBeenCalledWith(
        'user-9',
        UserRole.WAREHOUSE_STAFF,
      );
      expect(tokenStore.bumpTokenVersion).toHaveBeenCalledWith('user-9');
      expect(calls).toEqual(['write role', 'bump version']);
    });

    it('allows assigning ORDER_PROCESSOR and CUSTOMER_SUPPORT roles', async () => {
      await run('user-9', UserRole.ORDER_PROCESSOR);
      expect(userRepo.setRole).toHaveBeenCalledWith(
        'user-9',
        UserRole.ORDER_PROCESSOR,
      );
      expect(tokenStore.bumpTokenVersion).toHaveBeenCalledWith('user-9');
    });

    it('is a no-op if the user already has the requested role', async () => {
      userRepo.findById.mockResolvedValueOnce({
        id: 'user-9',
        role: UserRole.WAREHOUSE_STAFF,
      });
      expect(await code(run('user-9', UserRole.WAREHOUSE_STAFF))).toBe(
        'resolved',
      );
      expect(userRepo.setRole).not.toHaveBeenCalled();
      expect(tokenStore.bumpTokenVersion).not.toHaveBeenCalled();
    });

    it('answers USER-NOT-FOUND for an unknown user and does not touch tokens', async () => {
      userRepo.findById.mockResolvedValue(null);

      expect(await code(run('ghost', UserRole.ADMIN))).toBe(
        UserErrorCodes.USER_NOT_FOUND.code,
      );
      expect(tokenStore.bumpTokenVersion).not.toHaveBeenCalled();
    });

    it('lets an administrator confirm their own current role', async () => {
      expect(await code(run('admin-1', UserRole.SUPER_ADMIN, 'admin-1'))).toBe(
        'resolved',
      );
    });

    it('answers 503 when Redis fails after the role is saved, and a repeat finishes the job', async () => {
      tokenStore.bumpTokenVersion.mockRejectedValueOnce(
        new Error('redis down'),
      );

      await expect(run('user-9', UserRole.ADMIN)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(userRepo.setRole).toHaveBeenCalledTimes(1);

      await run('user-9', UserRole.ADMIN);

      expect(userRepo.setRole).toHaveBeenCalledTimes(2);
      expect(tokenStore.bumpTokenVersion).toHaveBeenCalledTimes(2);
    });
  });

  describe('role protection rules', () => {
    it('refuses to lower a SUPER_ADMIN by a non-super-admin with AUTH-023', async () => {
      userRepo.findById.mockImplementation(async (id: string) => {
        if (id === 'user-9')
          return { id: 'user-9', role: UserRole.SUPER_ADMIN };
        return { id: 'staff-1', role: UserRole.OPS_MANAGER };
      });

      expect(await code(run('user-9', UserRole.CUSTOMER, 'staff-1'))).toBe(
        AuthErrorCodes.ADMIN_CANNOT_BE_DEMOTED.code,
      );
      expect(userRepo.setRole).not.toHaveBeenCalled();
      expect(tokenStore.bumpTokenVersion).not.toHaveBeenCalled();
    });

    it('refuses an administrator changing/lowering their own role with AUTH-022', async () => {
      userRepo.findById.mockImplementation(async () => {
        return { id: 'admin-1', role: UserRole.SUPER_ADMIN };
      });

      expect(await code(run('admin-1', UserRole.CUSTOMER, 'admin-1'))).toBe(
        AuthErrorCodes.CANNOT_DEMOTE_SELF.code,
      );
      expect(userRepo.setRole).not.toHaveBeenCalled();
      expect(tokenStore.bumpTokenVersion).not.toHaveBeenCalled();
    });
  });
});
