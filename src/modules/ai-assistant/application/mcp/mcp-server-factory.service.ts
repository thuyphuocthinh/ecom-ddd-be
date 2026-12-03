import { Injectable } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { AiAssistantErrorCodes } from '@/core/index.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';
import type { McpDomain } from '../../domain/types/ai-assistant.types.js';
import { CustomerMcpToolsRegistrar } from './customer-mcp-tools.registrar.js';
import { GuestMcpToolsRegistrar } from './guest-mcp-tools.registrar.js';
import { OpsMcpToolsRegistrar } from './ops-mcp-tools.registrar.js';

export interface McpRequestCapabilities {
  canWriteOrders?: boolean;
  canReadSupport?: boolean;
}

@Injectable()
export class McpServerFactoryService {
  constructor(
    private readonly guestTools: GuestMcpToolsRegistrar,
    private readonly customerTools: CustomerMcpToolsRegistrar,
    private readonly opsTools: OpsMcpToolsRegistrar,
  ) {}

  async handleStatelessRequest(
    domain: McpDomain,
    userId: string | undefined,
    req: Request,
    res: Response,
    capabilities?: McpRequestCapabilities,
  ): Promise<void> {
    const server = this.createServerForDomain(domain, userId, capabilities);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    res.on('close', () => {
      void transport.close();
      void server.close();
    });

    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }

  private createServerForDomain(
    domain: McpDomain,
    userId: string | undefined,
    capabilities?: McpRequestCapabilities,
  ): McpServer {
    const server = new McpServer({
      name: `ecom-mcp-${domain}`,
      version: '1.0.0',
    });

    switch (domain) {
      case 'guest':
        this.guestTools.register(server);
        return server;
      case 'customer':
        if (!userId) {
          throw new AiAssistantDomainException(
            AiAssistantErrorCodes.INVALID_DELEGATION_TOKEN,
            'Customer MCP requires verified delegation subject',
          );
        }
        this.customerTools.register(server, userId);
        return server;
      case 'ops-orders':
        this.opsTools.registerOrders(
          server,
          Boolean(capabilities?.canWriteOrders),
          Boolean(capabilities?.canReadSupport),
        );
        return server;
      case 'ops-inventory':
        this.opsTools.registerInventory(server);
        return server;
      case 'ops-analytics':
        this.opsTools.registerAnalytics(
          server,
          Boolean(capabilities?.canReadSupport),
        );
        return server;
      default:
        throw new AiAssistantDomainException(
          AiAssistantErrorCodes.UNSUPPORTED_MCP_DOMAIN,
          `Unsupported MCP domain: ${String(domain)}`,
        );
    }
  }
}
