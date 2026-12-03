import { Global, Module } from '@nestjs/common';
import { WEBSOCKET_DISPATCHER } from './websocket.events.js';
import { AppWebSocketGateway } from './websocket.gateway.js';
import { WebSocketDispatcherService } from './websocket-dispatcher.service.js';

@Global()
@Module({
  providers: [
    AppWebSocketGateway,
    WebSocketDispatcherService,
    {
      provide: WEBSOCKET_DISPATCHER,
      useExisting: WebSocketDispatcherService,
    },
  ],
  exports: [WEBSOCKET_DISPATCHER, WebSocketDispatcherService],
})
export class WebSocketModule {}
