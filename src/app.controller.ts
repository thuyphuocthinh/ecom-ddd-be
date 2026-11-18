import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';

@ApiTags('System')
@Controller()
export class AppController {
  @Get('test-health')
  @ApiOperation({ summary: 'Check API health' })
  @ApiResponse({ status: 200, description: 'API is healthy' })
  testHealth() {
    return { status: 'ok', timestamp: new Date().toISOString() };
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
