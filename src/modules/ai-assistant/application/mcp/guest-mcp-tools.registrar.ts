import { Inject, Injectable, Optional } from '@nestjs/common';
import { KnowledgeAudience } from '@prisma/client';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  CATALOG_TOOL_PORT,
  type ICatalogToolPort,
} from '../ports/catalog-tool.port.js';
import {
  KNOWLEDGE_TOOL_PORT,
  type IKnowledgeToolPort,
} from '../ports/knowledge-tool.port.js';
import {
  MCP_READ_ONLY_ANNOTATIONS,
  registerSearchHelpDocsTool,
  runMcpTool,
} from './mcp-tool-helpers.util.js';

@Injectable()
export class GuestMcpToolsRegistrar {
  constructor(
    @Inject(CATALOG_TOOL_PORT)
    private readonly catalogPort: ICatalogToolPort,
    @Optional()
    @Inject(KNOWLEDGE_TOOL_PORT)
    private readonly knowledgePort?: IKnowledgeToolPort,
  ) {}

  register(server: McpServer): void {
    server.registerTool(
      'search_products',
      {
        description:
          'Search published products on the storefront by keyword, price range, category, stock or sale filter.',
        inputSchema: {
          search: z.string().trim().max(120).optional(),
          categoryId: z.string().trim().optional(),
          minPrice: z.number().nonnegative().optional(),
          maxPrice: z.number().nonnegative().optional(),
          inStock: z.boolean().optional(),
          onSale: z.boolean().optional(),
          sort: z
            .enum(['newest', 'price_asc', 'price_desc', 'relevance'])
            .optional(),
          page: z.number().int().min(1).max(50).optional(),
          limit: z.number().int().min(1).max(20).optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async (args) =>
        runMcpTool(() =>
          this.catalogPort.searchProducts({
            search: args.search,
            categoryId: args.categoryId,
            minPrice: args.minPrice,
            maxPrice: args.maxPrice,
            inStock: args.inStock,
            onSale: args.onSale,
            sort: args.sort ?? (args.search ? 'relevance' : 'newest'),
            page: args.page ?? 1,
            limit: args.limit ?? 8,
          }),
        ),
    );

    server.registerTool(
      'suggest_products',
      {
        description:
          'Autocomplete product names and matching categories from a short query.',
        inputSchema: {
          query: z.string().trim().min(1).max(80),
          limit: z.number().int().min(1).max(10).optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ query, limit }) =>
        runMcpTool(() => this.catalogPort.suggestProducts(query, limit ?? 5)),
    );

    server.registerTool(
      'get_product_detail',
      {
        description:
          'Get full published product details by product ID or slug, including SKUs, attributes, price and stock.',
        inputSchema: {
          idOrSlug: z.string().trim().min(1),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ idOrSlug }) =>
        runMcpTool(() => this.catalogPort.getProductDetail(idOrSlug)),
    );

    server.registerTool(
      'get_categories',
      {
        description:
          'List root product categories, or child categories under a parentId.',
        inputSchema: {
          parentId: z.string().trim().optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ parentId }) =>
        runMcpTool(() => this.catalogPort.getCategories(parentId)),
    );

    server.registerTool(
      'get_product_facets',
      {
        description:
          'Count how many published products exist in each child category for the given filters.',
        inputSchema: {
          parentId: z.string().trim().nullable().optional(),
          search: z.string().trim().max(120).optional(),
          inStock: z.boolean().optional(),
          onSale: z.boolean().optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ parentId, search, inStock, onSale }) =>
        runMcpTool(() =>
          this.catalogPort.getProductFacets(parentId ?? null, {
            search,
            inStock,
            onSale,
          }),
        ),
    );

    if (this.knowledgePort) {
      registerSearchHelpDocsTool(server, this.knowledgePort, [
        KnowledgeAudience.STOREFRONT,
        KnowledgeAudience.ALL,
      ]);
    }
  }
}
