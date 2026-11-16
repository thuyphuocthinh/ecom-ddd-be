import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryBus } from '@nestjs/cqrs';
import { UsersContactAdapter } from './users-contact.adapter.js';

describe('UsersContactAdapter', () => {
  let adapter: UsersContactAdapter;
  let queryBus: { execute: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    queryBus = { execute: vi.fn() };
    adapter = new UsersContactAdapter(queryBus as unknown as QueryBus);
  });

  it('maps User query result into CustomerContactDto', async () => {
    queryBus.execute.mockResolvedValue({
      id: 'user-123',
      email: 'test@example.com',
      displayName: 'Trần Văn B',
    });

    const contact = await adapter.getContact('user-123');

    expect(contact).toEqual({
      userId: 'user-123',
      email: 'test@example.com',
      displayName: 'Trần Văn B',
    });
  });

  it('defaults displayName to "Quý khách" when user has no displayName', async () => {
    queryBus.execute.mockResolvedValue({
      id: 'user-456',
      email: 'no-name@example.com',
      displayName: null,
    });

    const contact = await adapter.getContact('user-456');

    expect(contact?.displayName).toBe('Quý khách');
  });

  it('returns null when queryBus throws an error', async () => {
    queryBus.execute.mockRejectedValue(new Error('User not found'));

    const contact = await adapter.getContact('non-existent');

    expect(contact).toBeNull();
  });
});
