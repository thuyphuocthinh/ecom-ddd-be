import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CommandBus } from '@nestjs/cqrs';
import { FacebookAuthController } from './facebook-auth.controller.js';
import { FacebookLoginCommand } from '../../application/index.js';
import { FacebookTokenDto } from '../dtos/index.js';
import type { IClientInfo } from '@/core/index.js';

describe('FacebookAuthController', () => {
  let controller: FacebookAuthController;
  let commandBus: { execute: ReturnType<typeof vi.fn> };

  const CLIENT: IClientInfo = {
    ip: '192.168.1.1',
    userAgent: 'Vitest / Node.js',
  };

  beforeEach(() => {
    commandBus = { execute: vi.fn() };
    controller = new FacebookAuthController(
      commandBus as unknown as CommandBus,
    );
  });

  it('delegates login to CommandBus with FacebookLoginCommand', async () => {
    const dto: FacebookTokenDto = {
      accessToken: 'valid-facebook-user-access-token',
    };
    const mockResponse = {
      accessToken: 'jwt-access-token',
      refreshToken: 'jwt-refresh-token',
      isNewUser: true,
    };
    commandBus.execute.mockResolvedValue(mockResponse);

    const result = await controller.login(dto, CLIENT);

    expect(result).toEqual(mockResponse);
    expect(commandBus.execute).toHaveBeenCalledWith(
      new FacebookLoginCommand(dto.accessToken, CLIENT),
    );
  });
});
