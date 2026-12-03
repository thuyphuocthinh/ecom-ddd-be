import type { ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { DomainException } from '../../../domain/exceptions/domain.exception.js';
import { AuthErrorCodes } from '../../../domain/exceptions/error-codes.js';
import { SystemWsEvent } from '../websocket.events.js';
import { WebsocketExceptionsFilter } from './ws-exception.filter.js';

describe('WebsocketExceptionsFilter', () => {
  it('emits RFC 9457 ProblemDetails envelope and invokes ack callback with error', () => {
    const filter = new WebsocketExceptionsFilter();
    const emit = vi.fn();
    const ack = vi.fn();

    const host = {
      switchToWs: () => ({
        getClient: () => ({ id: 'sock-1', emit }),
        getPattern: () => SystemWsEvent.HEARTBEAT,
      }),
      getArgByIndex: (index: number) => (index === 2 ? ack : undefined),
    } as unknown as ArgumentsHost;

    filter.catch(new DomainException(AuthErrorCodes.TOKEN_EXPIRED), host);

    expect(emit).toHaveBeenCalledTimes(1);
    const [eventName, envelope] = emit.mock.calls[0];
    expect(eventName).toBe(SystemWsEvent.EXCEPTION);
    expect(envelope.event).toBe(SystemWsEvent.EXCEPTION);
    expect(envelope.data).toMatchObject({
      status: AuthErrorCodes.TOKEN_EXPIRED.status,
      code: AuthErrorCodes.TOKEN_EXPIRED.code,
      instance: `ws://${SystemWsEvent.HEARTBEAT}`,
    });

    expect(ack).toHaveBeenCalledWith({
      ok: false,
      error: envelope.data,
    });
  });
});
