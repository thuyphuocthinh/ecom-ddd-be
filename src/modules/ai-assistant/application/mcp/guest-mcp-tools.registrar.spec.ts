import { describe, it, expect, vi, beforeEach } from 'vitest';
import { KnowledgeAudience, KnowledgeCategory } from '@prisma/client';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { ICatalogToolPort } from '../ports/catalog-tool.port.js';
import type { IKnowledgeToolPort } from '../ports/knowledge-tool.port.js';
import { GuestMcpToolsRegistrar } from './guest-mcp-tools.registrar.js';

async function connectTestClient(
  setup: (server: McpServer) => void,
): Promise<{ client: Client; close: () => Promise<void> }> {
  const server = new McpServer({ name: 'test-guest', version: '1.0.0' });
  setup(server);
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

describe('GuestMcpToolsRegistrar', () => {
  let catalogPort: {
    searchProducts: ReturnType<typeof vi.fn>;
    suggestProducts: ReturnType<typeof vi.fn>;
    getProductDetail: ReturnType<typeof vi.fn>;
    getCategories: ReturnType<typeof vi.fn>;
    getProductFacets: ReturnType<typeof vi.fn>;
  };
  let registrar: GuestMcpToolsRegistrar;

  beforeEach(() => {
    catalogPort = {
      searchProducts: vi.fn(),
      suggestProducts: vi.fn(),
      getProductDetail: vi.fn(),
      getCategories: vi.fn(),
      getProductFacets: vi.fn(),
    };
    registrar = new GuestMcpToolsRegistrar(
      catalogPort as unknown as ICatalogToolPort,
    );
  });

  it('registers only public read-only catalog tools', async () => {
    const { client, close } = await connectTestClient((s) =>
      registrar.register(s),
    );
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([
        'get_categories',
        'get_product_detail',
        'get_product_facets',
        'search_products',
        'suggest_products',
      ]);
      for (const tool of tools) {
        expect(tool.annotations?.readOnlyHint).toBe(true);
        expect(tool.annotations?.destructiveHint).toBe(false);
      }
    } finally {
      await close();
    }
  });

  it('defaults search_products sort to relevance when search is provided, newest otherwise', async () => {
    catalogPort.searchProducts.mockResolvedValue({ items: [], meta: {} });
    const { client, close } = await connectTestClient((s) =>
      registrar.register(s),
    );
    try {
      await client.callTool({
        name: 'search_products',
        arguments: { search: 'ao thun' },
      });
      expect(catalogPort.searchProducts).toHaveBeenCalledWith(
        expect.objectContaining({
          search: 'ao thun',
          sort: 'relevance',
          page: 1,
          limit: 8,
        }),
      );

      await client.callTool({
        name: 'search_products',
        arguments: { inStock: true },
      });
      expect(catalogPort.searchProducts).toHaveBeenLastCalledWith(
        expect.objectContaining({
          inStock: true,
          sort: 'newest',
        }),
      );
    } finally {
      await close();
    }
  });

  it('returns structured MCP error payload instead of throwing when port fails', async () => {
    catalogPort.getProductDetail.mockRejectedValue(
      new Error('Product not found'),
    );
    const { client, close } = await connectTestClient((s) =>
      registrar.register(s),
    );
    try {
      const res = await client.callTool({
        name: 'get_product_detail',
        arguments: { idOrSlug: 'missing-id' },
      });
      expect(res.isError).toBe(true);
      expect(JSON.parse((res.content[0] as { text: string }).text)).toEqual({
        error: 'Product not found',
      });
    } finally {
      await close();
    }
  });

  it('invokes suggest_products, get_product_detail, get_categories, and get_product_facets cleanly', async () => {
    catalogPort.suggestProducts.mockResolvedValue({
      products: [],
      categories: [],
    });
    catalogPort.getProductDetail.mockResolvedValue({
      id: 'p-1',
      name: 'Ao Thun',
    });
    catalogPort.getCategories.mockResolvedValue([{ id: 'c-1', name: 'Ao' }]);
    catalogPort.getProductFacets.mockResolvedValue([
      { categoryId: 'c-1', count: 3 },
    ]);

    const { client, close } = await connectTestClient((s) =>
      registrar.register(s),
    );
    try {
      await client.callTool({
        name: 'suggest_products',
        arguments: { query: 'ao' },
      });
      expect(catalogPort.suggestProducts).toHaveBeenCalledWith('ao', 5);

      const detailRes = await client.callTool({
        name: 'get_product_detail',
        arguments: { idOrSlug: 'ao-thun' },
      });
      expect(
        JSON.parse((detailRes.content[0] as { text: string }).text),
      ).toEqual({
        id: 'p-1',
        name: 'Ao Thun',
      });

      await client.callTool({
        name: 'get_categories',
        arguments: { parentId: 'root-1' },
      });
      expect(catalogPort.getCategories).toHaveBeenCalledWith('root-1');

      await client.callTool({
        name: 'get_product_facets',
        arguments: { search: 'ao', inStock: true },
      });
      expect(catalogPort.getProductFacets).toHaveBeenCalledWith(null, {
        search: 'ao',
        inStock: true,
        onSale: undefined,
      });
    } finally {
      await close();
    }
  });

  it('registers search_help_docs scoped strictly to STOREFRONT and ALL audiences', async () => {
    const knowledgePort: IKnowledgeToolPort = {
      searchHelpDocs: vi.fn().mockResolvedValue({
        query: 'đổi trả',
        hits: [],
      }),
    };
    const registrarWithKnowledge = new GuestMcpToolsRegistrar(
      catalogPort as unknown as ICatalogToolPort,
      knowledgePort,
    );
    const { client, close } = await connectTestClient((s) =>
      registrarWithKnowledge.register(s),
    );
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toContain('search_help_docs');

      await client.callTool({
        name: 'search_help_docs',
        arguments: {
          query: 'đổi trả',
          category: KnowledgeCategory.POLICY,
          limit: 3,
        },
      });
      expect(knowledgePort.searchHelpDocs).toHaveBeenCalledWith({
        query: 'đổi trả',
        allowedAudiences: [KnowledgeAudience.STOREFRONT, KnowledgeAudience.ALL],
        category: KnowledgeCategory.POLICY,
        limit: 3,
      });
    } finally {
      await close();
    }
  });
});
