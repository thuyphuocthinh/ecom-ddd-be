import { Inject, Injectable, Optional } from '@nestjs/common';
import { KnowledgeAudience } from '@prisma/client';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  SUPPORT_TICKET_PORT,
  type ISupportTicketPort,
} from '../../../support/application/index.js';
import {
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
} from '../../../support/domain/index.js';
import { OPS_TOOL_PORT, type IOpsToolPort } from '../ports/ops-tool.port.js';
import {
  KNOWLEDGE_TOOL_PORT,
  type IKnowledgeToolPort,
} from '../ports/knowledge-tool.port.js';
import {
  MCP_READ_ONLY_ANNOTATIONS,
  registerSearchHelpDocsTool,
  runMcpTool,
} from './mcp-tool-helpers.util.js';

const OPS_ALLOWED_AUDIENCES: readonly KnowledgeAudience[] = [
  KnowledgeAudience.STOREFRONT,
  KnowledgeAudience.ADMIN_OPS,
  KnowledgeAudience.ALL,
];

@Injectable()
export class OpsMcpToolsRegistrar {
  constructor(
    @Inject(OPS_TOOL_PORT)
    private readonly opsPort: IOpsToolPort,
    @Optional()
    @Inject(KNOWLEDGE_TOOL_PORT)
    private readonly knowledgePort?: IKnowledgeToolPort,
    @Optional()
    @Inject(SUPPORT_TICKET_PORT)
    private readonly supportPort?: ISupportTicketPort,
  ) {}

  registerOrders(
    server: McpServer,
    canWriteOrders: boolean = false,
    canReadSupport: boolean = false,
  ): void {
    server.registerTool(
      'admin_list_orders',
      {
        description:
          'List orders across all customers with status, payment method and search filters.',
        inputSchema: {
          page: z.number().int().min(1).max(100).optional(),
          limit: z.number().int().min(1).max(50).optional(),
          status: z
            .enum([
              'PENDING',
              'PAYMENT_PROCESSING',
              'CONFIRMED',
              'SHIPPING',
              'DELIVERED',
              'CANCELLED',
              'EXPIRED',
            ])
            .optional(),
          paymentMethod: z.enum(['COD', 'ONLINE']).optional(),
          q: z.string().trim().max(100).optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async (args) =>
        runMcpTool(() =>
          this.opsPort.listOrders({
            page: args.page ?? 1,
            limit: args.limit ?? 20,
            status: args.status,
            paymentMethod: args.paymentMethod,
            q: args.q,
          }),
        ),
    );

    server.registerTool(
      'admin_get_order',
      {
        description: 'Get full admin details for any order ID.',
        inputSchema: {
          orderId: z.string().trim().min(1),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ orderId }) =>
        runMcpTool(() => this.opsPort.getOrderDetail(orderId)),
    );

    server.registerTool(
      'admin_order_counts',
      {
        description: 'Get order count grouped by status.',
        inputSchema: {},
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async () => runMcpTool(() => this.opsPort.getOrderCounts()),
    );

    if (canWriteOrders) {
      server.registerTool(
        'admin_cancel_order',
        {
          description:
            'Cancel an unshipped order as Admin Ops with an audit reason. Requires ORDERS_CANCEL permission and HITL confirmation.',
          inputSchema: {
            orderId: z.string().trim().min(1),
            reason: z.string().trim().min(3).max(300),
          },
          annotations: {
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: true,
          },
        },
        async ({ orderId, reason }) =>
          runMcpTool(() => this.opsPort.cancelOrder(orderId, reason)),
      );
    }

    this.registerPendingStockRiskTool(server);
    if (canReadSupport) {
      this.registerSupportTools(server);
    }
    this.registerSharedKnowledgeTool(server);
  }

  registerInventory(server: McpServer): void {
    server.registerTool(
      'list_inventory',
      {
        description:
          'List SKU stock levels filtered by LOW/OUT stock or keyword.',
        inputSchema: {
          page: z.number().int().min(1).max(100).optional(),
          limit: z.number().int().min(1).max(50).optional(),
          status: z.enum(['LOW', 'OUT']).optional(),
          q: z.string().trim().max(100).optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async (args) =>
        runMcpTool(() =>
          this.opsPort.listInventory({
            page: args.page ?? 1,
            limit: args.limit ?? 20,
            status: args.status,
            q: args.q,
          }),
        ),
    );

    server.registerTool(
      'get_inventory_stats',
      {
        description:
          'Get overall SKU counts, total stock, low-stock and out-of-stock counts.',
        inputSchema: {},
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async () => runMcpTool(() => this.opsPort.getInventoryStats()),
    );

    this.registerPendingStockRiskTool(server);
    this.registerSharedKnowledgeTool(server);
  }

  registerAnalytics(server: McpServer, canReadSupport: boolean = false): void {
    server.registerTool(
      'get_dashboard_kpis',
      {
        description:
          'Get revenue, order volume and conversion KPIs for the past N days.',
        inputSchema: {
          rangeDays: z.number().int().min(1).max(365).optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ rangeDays }) =>
        runMcpTool(() => this.opsPort.getDashboardKpis(rangeDays ?? 7)),
    );

    server.registerTool(
      'get_revenue_chart',
      {
        description:
          'Get daily revenue chart comparing current vs previous period.',
        inputSchema: {
          rangeDays: z.number().int().min(1).max(365).optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ rangeDays }) =>
        runMcpTool(() => this.opsPort.getRevenueChart(rangeDays ?? 7)),
    );

    server.registerTool(
      'get_top_products',
      {
        description: 'Get top performing products by revenue and units sold.',
        inputSchema: {
          limit: z.number().int().min(1).max(20).optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ limit }) =>
        runMcpTool(() => this.opsPort.getTopProducts(limit ?? 5)),
    );

    server.registerTool(
      'admin_sales_summary_by_range',
      {
        description:
          'Aggregate order count, cancelled rate, gross revenue, and AOV between two ISO-8601 timestamps.',
        inputSchema: {
          fromDate: z.string().trim().min(10),
          toDate: z.string().trim().min(10),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ fromDate, toDate }) =>
        runMcpTool(() =>
          this.opsPort.getSalesSummaryByRange({ fromDate, toDate }),
        ),
    );

    if (canReadSupport) {
      this.registerSupportTools(server);
    }
    this.registerSharedKnowledgeTool(server);
  }

  private registerSupportTools(server: McpServer): void {
    if (!this.supportPort) return;
    const supportPort = this.supportPort;

    server.registerTool(
      'admin_support_ticket_counts',
      {
        description:
          'Get customer support ticket counts grouped by status (OPEN, IN_PROGRESS, WAITING_CUSTOMER, RESOLVED, CLOSED, and total).',
        inputSchema: {},
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async () => runMcpTool(() => supportPort.getAdminTicketCounts()),
    );

    server.registerTool(
      'admin_list_support_tickets',
      {
        description:
          'List customer support tickets for CSKH / Admin Ops with status, category, priority, unassigned, or search filters.',
        inputSchema: {
          status: z.nativeEnum(SupportTicketStatus).optional(),
          category: z.nativeEnum(SupportTicketCategory).optional(),
          priority: z.nativeEnum(SupportTicketPriority).optional(),
          unassignedOnly: z.boolean().optional(),
          search: z.string().trim().max(120).optional(),
          page: z.number().int().min(1).max(100).optional(),
          limit: z.number().int().min(1).max(50).optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async (args) =>
        runMcpTool(async () => {
          const result = await supportPort.listAdminTickets({
            status: args.status,
            category: args.category,
            priority: args.priority,
            unassignedOnly: args.unassignedOnly,
            search: args.search,
            page: args.page ?? 1,
            limit: args.limit ?? 20,
          });
          return {
            items: result.data.map((t) => ({
              ticketId: t.id,
              ticketCode: t.ticketCode,
              subject: t.subject,
              category: t.category,
              priority: t.priority,
              status: t.status,
              customerName: t.customer.displayName ?? t.customer.email,
              assignedTo:
                t.assignedTo?.displayName ?? t.assignedTo?.email ?? null,
              orderId: t.orderId,
              messageCount: t.messageCount,
              updatedAt: t.updatedAt.toISOString(),
            })),
            meta: result.meta,
          };
        }),
    );
  }

  private registerPendingStockRiskTool(server: McpServer): void {
    server.registerTool(
      'admin_pending_orders_stock_risk',
      {
        description:
          'Cross-check active unshipped orders (PENDING/CONFIRMED) against current SKU stock levels to surface low-stock or oversold risks in one call.',
        inputSchema: {
          limitOrders: z.number().int().min(1).max(100).optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ limitOrders }) =>
        runMcpTool(() => this.opsPort.getPendingOrdersStockRisk(limitOrders)),
    );
  }

  private registerSharedKnowledgeTool(server: McpServer): void {
    if (!this.knowledgePort) return;
    registerSearchHelpDocsTool(
      server,
      this.knowledgePort,
      OPS_ALLOWED_AUDIENCES,
    );
  }
}
