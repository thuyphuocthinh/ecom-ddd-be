import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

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
