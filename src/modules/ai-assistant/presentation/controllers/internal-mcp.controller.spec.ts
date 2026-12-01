import { describe, it, expect, vi } from 'vitest';
import type { Response } from 'express';
import { McpServerFactoryService } from '../../application/mcp/mcp-server-factory.service.js';
import type { McpAuthenticatedRequest } from '../guards/internal-mcp.guard.js';
import { InternalMcpController } from './internal-mcp.controller.js';

describe('InternalMcpController', () => {
  it('delegates authenticated domain and userId to McpServerFactoryService', async () => {
    const mcpFactory = {
      handleStatelessRequest: vi.fn().mockResolvedValue(undefined),
    };
    const controller = new InternalMcpController(
      mcpFactory as unknown as McpServerFactoryService,
    );

    const req = {
      mcpAuth: { domain: 'customer', userId: 'cust-1' },
    } as unknown as McpAuthenticatedRequest;
    const res = {} as Response;

    await controller.handleMcp(req, res);

    expect(mcpFactory.handleStatelessRequest).toHaveBeenCalledWith(
      'customer',
      'cust-1',
      req,
      res,
      { canWriteOrders: undefined },
    );
  });

  it('passes undefined userId for guest domain', async () => {
    const mcpFactory = {
      handleStatelessRequest: vi.fn().mockResolvedValue(undefined),
    };
    const controller = new InternalMcpController(
      mcpFactory as unknown as McpServerFactoryService,
    );

    const req = {
      mcpAuth: { domain: 'guest' },
    } as unknown as McpAuthenticatedRequest;
    const res = {} as Response;

    await controller.handleMcp(req, res);

    expect(mcpFactory.handleStatelessRequest).toHaveBeenCalledWith(
      'guest',
      undefined,
      req,
      res,
      { canWriteOrders: undefined },
    );
  });
});
