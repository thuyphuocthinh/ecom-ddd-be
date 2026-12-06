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
          'Search published products on the storefront by keyword, price range, minimum rating, category, stock or sale filter.',
        inputSchema: {
          search: z.string().trim().max(120).optional(),
          categoryId: z.string().trim().optional(),
          minPrice: z.number().nonnegative().optional(),
          maxPrice: z.number().nonnegative().optional(),
          minRating: z.number().min(1).max(5).optional(),
          inStock: z.boolean().optional(),
          onSale: z.boolean().optional(),
          sort: z
            .enum([
              'newest',
              'price_asc',
              'price_desc',
              'relevance',
              'rating_desc',
            ])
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
            minRating: args.minRating,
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

    server.registerTool(
      'get_product_reviews',
      {
        description:
          'Read verified-purchase customer reviews, rating average and 1-5 star breakdown for a product.',
        inputSchema: {
          productId: z.string().trim().min(1),
          rating: z.number().int().min(1).max(5).optional(),
          sort: z.enum(['newest', 'rating_desc', 'rating_asc']).optional(),
          cursor: z.string().trim().optional(),
          limit: z.number().int().min(1).max(20).optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async (args) =>
        runMcpTool(() =>
          this.catalogPort.getProductReviews({
            productId: args.productId,
            rating: args.rating,
            sort: args.sort,
            cursor: args.cursor,
            limit: args.limit ?? 5,
          }),
        ),
    );

    server.registerTool(
      'list_provinces',
      {
        description:
          'List Vietnam provinces and centrally governed cities (code, name, fullName), optionally filtered by keyword.',
        inputSchema: {
          search: z.string().trim().max(80).optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ search }) =>
        runMcpTool(() => this.catalogPort.listProvinces(search)),
    );

    server.registerTool(
      'list_wards',
      {
        description:
          'List wards/communes/special zones of a province by provinceCode to resolve wardCode for shipping estimation, optionally filtered by keyword.',
        inputSchema: {
          provinceCode: z.string().trim().min(1).max(16),
          search: z.string().trim().max(80).optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ provinceCode, search }) =>
        runMcpTool(() => this.catalogPort.listWards(provinceCode, search)),
    );

    if (this.knowledgePort) {
      registerSearchHelpDocsTool(server, this.knowledgePort, [
        KnowledgeAudience.STOREFRONT,
        KnowledgeAudience.ALL,
      ]);
    }
  }
}
