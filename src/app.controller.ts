import { Controller, Get, Optional } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { RabbitMQService } from './core/index.js';

@ApiTags('System')
@Controller()
export class AppController {
  constructor(@Optional() private readonly rabbit?: RabbitMQService) {}

  @Get('test-health')
  @ApiOperation({ summary: 'Check API health' })
  @ApiResponse({ status: 200, description: 'API is healthy' })
  testHealth() {
    const jobQueue = process.env.JOB_QUEUE ?? 'rabbitmq';
    const rabbitmq =
      jobQueue === 'inline'
        ? 'disabled'
        : this.rabbit?.isConnected()
          ? 'connected'
          : 'disconnected';

    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      jobQueue,
      rabbitmq,
    };
  }

  @Get('test-shutdown')
  @ApiOperation({
    summary: 'Test graceful shutdown with simulated in-flight delay',
  })
  @ApiResponse({ status: 200, description: 'Request completed safely' })
  async testShutdown() {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    return { status: 'success', finishedAt: new Date().toISOString() };
  }
}
