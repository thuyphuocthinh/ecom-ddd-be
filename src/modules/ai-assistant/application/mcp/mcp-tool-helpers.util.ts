import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { KnowledgeCategory, type KnowledgeAudience } from '@prisma/client';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { IKnowledgeToolPort } from '../ports/knowledge-tool.port.js';

export const MCP_READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
} as const;

export function toMcpJsonResult(data: unknown): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(data) }],
  };
}

export function toMcpErrorResult(error: unknown): CallToolResult {
  const message =
    error instanceof Error ? error.message : 'Unexpected MCP tool error';
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: message }) }],
  };
}

/** Uniform wrapper so every MCP tool returns structured errors instead of crashing the transport. */
export async function runMcpTool(
  fn: () => Promise<unknown>,
): Promise<CallToolResult> {
  try {
    return toMcpJsonResult(await fn());
  } catch (error) {
    return toMcpErrorResult(error);
  }
}

export function formatAttributes(
  attributes: Record<string, string> | null | undefined,
): string {
  if (!attributes) return '';
  return Object.entries(attributes)
    .map(([key, value]) => `${key}: ${value}`)
    .join(', ');
}

export function registerSearchHelpDocsTool(
  server: McpServer,
  knowledgePort: IKnowledgeToolPort,
  allowedAudiences: readonly KnowledgeAudience[],
): void {
  server.registerTool(
    'search_help_docs',
    {
      description:
        'Search system guides, return/shipping/payment policies, size charts, and operational SOP documentation.',
      inputSchema: {
        query: z.string().trim().min(2).max(200),
        category: z.nativeEnum(KnowledgeCategory).optional(),
        limit: z.number().int().min(1).max(6).optional(),
      },
      annotations: MCP_READ_ONLY_ANNOTATIONS,
    },
    async (args) =>
      runMcpTool(() =>
        knowledgePort.searchHelpDocs({
          query: args.query,
          allowedAudiences,
          category: args.category,
          limit: args.limit ?? 4,
        }),
      ),
  );
}
