import { ArgumentsHost, Catch, Logger } from '@nestjs/common';
import { BaseWsExceptionFilter } from '@nestjs/websockets';
import { randomUUID } from 'node:crypto';
import type { Socket } from 'socket.io';
import { buildProblemDetails } from '../../../http/filters/problem-details.mapper.js';
import {
  SystemWsEvent,
  type WsAckResponse,
  type WsEventEnvelope,
} from '../websocket.events.js';

@Catch()
export class WebsocketExceptionsFilter extends BaseWsExceptionFilter {
  private readonly logger = new Logger(WebsocketExceptionsFilter.name);

  override catch(exception: unknown, host: ArgumentsHost): void {
    const wsCtx = host.switchToWs();
    const client = wsCtx.getClient<Socket>();
    const pattern = wsCtx.getPattern?.() || 'ws';
    const traceId = randomUUID();

    const { problem } = buildProblemDetails(exception, {
      instance: `ws://${pattern}`,
      traceId,
    });

    this.logger.warn(
      `WS ${pattern} (${client.id}) - ${problem.status} [${problem.code}] ${problem.detail}`,
    );

    const envelope: WsEventEnvelope<typeof problem> = {
      event: SystemWsEvent.EXCEPTION,
      data: problem,
      timestamp: problem.timestamp,
      traceId,
    };
    client.emit(SystemWsEvent.EXCEPTION, envelope);

    const ack = host.getArgByIndex(2);
    if (typeof ack === 'function') {
      const ackError: WsAckResponse<never> = { ok: false, error: problem };
      ack(ackError);
    }
  }
}
