import { All, Controller, Req, Res, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { SkipTimeout } from '@/core/index.js';
import { McpServerFactoryService } from '../../application/mcp/mcp-server-factory.service.js';
import {
  InternalMcpGuard,
  type McpAuthenticatedRequest,
} from '../guards/internal-mcp.guard.js';

@ApiExcludeController()
@Controller('internal/mcp')
@UseGuards(InternalMcpGuard)
export class InternalMcpController {
  constructor(private readonly mcpFactory: McpServerFactoryService) {}

  @All(':domain')
  @SkipTimeout()
  async handleMcp(
    @Req() req: McpAuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    const auth = req.mcpAuth!;
    await this.mcpFactory.handleStatelessRequest(
      auth.domain,
      auth.userId,
      req,
      res,
      {
        canWriteOrders: auth.canWriteOrders,
        canReadSupport: auth.canReadSupport,
      },
    );
  }
}
