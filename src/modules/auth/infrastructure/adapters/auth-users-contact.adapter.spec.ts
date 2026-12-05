import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import type { QueryBus } from '@nestjs/cqrs';
import { DomainException, UserErrorCodes } from '@/core/index.js';
import { GetMeQuery } from '../../../users/application/index.js';
import { AuthUsersContactAdapter } from './auth-users-contact.adapter.js';

describe('AuthUsersContactAdapter', () => {
  let queryBus: { execute: ReturnType<typeof vi.fn> };
  let adapter: AuthUsersContactAdapter;

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    queryBus = { execute: vi.fn() };
    adapter = new AuthUsersContactAdapter(queryBus as unknown as QueryBus);
  });

  it('resolves id and email via GetMeQuery', async () => {
    queryBus.execute.mockResolvedValueOnce({
      id: 'user-1',
      email: 'customer@example.com',
    });

    await expect(adapter.getContact('user-1')).resolves.toEqual({
      id: 'user-1',
      email: 'customer@example.com',
    });
    expect(queryBus.execute).toHaveBeenCalledWith(new GetMeQuery('user-1'));
  });

  it('returns null when Users module reports USER_NOT_FOUND so consumer does not retry dead accounts', async () => {
    queryBus.execute.mockRejectedValueOnce(
      new DomainException(UserErrorCodes.USER_NOT_FOUND, 'User not found'),
    );

    await expect(adapter.getContact('missing-user')).resolves.toBeNull();
  });

  it('rethrows transient infrastructure errors so transactional inbox can release and retry', async () => {
    queryBus.execute.mockRejectedValueOnce(new Error('DB connection lost'));

    await expect(adapter.getContact('user-1')).rejects.toThrow(
      'DB connection lost',
    );
  });
});
