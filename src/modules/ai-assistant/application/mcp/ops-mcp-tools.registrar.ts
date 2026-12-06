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
import type { McpOpsCapabilities } from '../../domain/types/ai-assistant.types.js';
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

export interface OpsRegistrarOptions extends McpOpsCapabilities {
  staffId?: string;
}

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
    canWriteOrdersOrOptions: boolean | OpsRegistrarOptions = false,
    canReadSupportLegacy: boolean = false,
  ): void {
    const caps: OpsRegistrarOptions =
      typeof canWriteOrdersOrOptions === 'boolean'
        ? {
            canWriteOrders: canWriteOrdersOrOptions,
            canReadSupport: canReadSupportLegacy,
          }
        : canWriteOrdersOrOptions;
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

    if (caps.canWriteOrders) {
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

    if (caps.canUpdateOrderStatus) {
      server.registerTool(
        'admin_ship_order',
        {
          description:
            'Dispatch a CONFIRMED order to SHIPPING via GHN and create shipment tracking. Requires ORDERS_UPDATE_STATUS permission and HITL confirmation.',
          inputSchema: {
            orderId: z.string().trim().min(1),
            weightInGrams: z.number().int().min(1).max(50000).optional(),
            note: z.string().trim().max(300).optional(),
            requiredNote: z
              .enum(['CHOXEMHANGKHONGTHU', 'CHOTHUBANG', 'KHONGCHOXEMHANG'])
              .optional(),
          },
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
          },
        },
        async ({ orderId, weightInGrams, note, requiredNote }) =>
          runMcpTool(() =>
            this.opsPort.shipOrder(orderId, {
              ...(weightInGrams !== undefined ? { weightInGrams } : {}),
              ...(note !== undefined ? { note } : {}),
              ...(requiredNote !== undefined ? { requiredNote } : {}),
            }),
          ),
      );

      server.registerTool(
        'admin_deliver_order',
        {
          description:
            'Mark a SHIPPING order as DELIVERED. Requires ORDERS_UPDATE_STATUS permission and HITL confirmation.',
          inputSchema: {
            orderId: z.string().trim().min(1),
          },
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
          },
        },
        async ({ orderId }) =>
          runMcpTool(() => this.opsPort.deliverOrder(orderId)),
      );
    }

    this.registerPendingStockRiskTool(server);
    if (caps.canReadSupport || caps.canWriteSupport) {
      this.registerSupportTools(server, caps);
    }
    this.registerSharedKnowledgeTool(server);
  }

  registerInventory(server: McpServer, caps: OpsRegistrarOptions = {}): void {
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

    if (caps.canAdjustInventory) {
      server.registerTool(
        'admin_adjust_inventory_stock',
        {
          description:
            'Set totalStock (on-hand) for a SKU. Cannot go below currently reserved stock. Requires INVENTORY_ADJUST permission and HITL confirmation.',
          inputSchema: {
            skuId: z.string().trim().min(1),
            totalStock: z.number().int().min(0).max(1000000),
          },
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
          },
        },
        async ({ skuId, totalStock }) =>
          runMcpTool(() =>
            this.opsPort.adjustInventoryStock(skuId, totalStock),
          ),
      );
    }

    this.registerPendingStockRiskTool(server);
    if (caps.canReadProducts || caps.canUpdateProducts) {
      this.registerCatalogTools(server, caps);
    }
    this.registerSharedKnowledgeTool(server);
  }

  registerAnalytics(
    server: McpServer,
    canReadSupportOrOptions: boolean | OpsRegistrarOptions = false,
  ): void {
    const caps: OpsRegistrarOptions =
      typeof canReadSupportOrOptions === 'boolean'
        ? { canReadSupport: canReadSupportOrOptions }
        : canReadSupportOrOptions;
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

    if (caps.canReadSupport || caps.canWriteSupport) {
      this.registerSupportTools(server, caps);
    }
    if (caps.canReadProducts || caps.canUpdateProducts) {
      this.registerCatalogTools(server, caps);
    }
    if (caps.canReadVouchers || caps.canUpdateVouchers) {
      this.registerVoucherTools(server, caps);
    }
    this.registerSharedKnowledgeTool(server);
  }

  private registerSupportTools(
    server: McpServer,
    caps: OpsRegistrarOptions,
  ): void {
    if (!this.supportPort) return;
    const supportPort = this.supportPort;

    if (caps.canReadSupport) {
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

      server.registerTool(
        'admin_get_support_ticket',
        {
          description:
            'Get full admin detail of a support ticket including AI handover summary, version, and all customer/staff/internal messages.',
          inputSchema: {
            ticketId: z.string().trim().min(1),
          },
          annotations: MCP_READ_ONLY_ANNOTATIONS,
        },
        async ({ ticketId }) =>
          runMcpTool(async () => {
            const ticket = await supportPort.getAdminTicketDetail(ticketId);
            return {
              ticketId: ticket.id,
              ticketCode: ticket.ticketCode,
              subject: ticket.subject,
              category: ticket.category,
              priority: ticket.priority,
              status: ticket.status,
              version: ticket.version,
              orderId: ticket.orderId,
              aiHandoverSummary: ticket.aiHandoverSummary,
              customer: {
                id: ticket.customer.id,
                name: ticket.customer.displayName ?? ticket.customer.email,
              },
              assignedTo: ticket.assignedTo
                ? {
                    id: ticket.assignedTo.id,
                    name:
                      ticket.assignedTo.displayName ?? ticket.assignedTo.email,
                  }
                : null,
              updatedAt: ticket.updatedAt.toISOString(),
              messages: ticket.messages.map((m) => ({
                id: m.id,
                senderType: m.senderType,
                senderName: m.senderName,
                isInternal: m.isInternal,
                body: m.body,
                attachments: [...m.attachments],
                createdAt: m.createdAt.toISOString(),
              })),
            };
          }),
      );
    }

    if (caps.canWriteSupport && caps.staffId) {
      const staffId = caps.staffId;

      server.registerTool(
        'admin_claim_support_ticket',
        {
          description:
            'Claim an unassigned support ticket for the signed-in staff user. Requires SUPPORT_WRITE permission.',
          inputSchema: {
            ticketId: z.string().trim().min(1),
          },
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
          },
        },
        async ({ ticketId }) =>
          runMcpTool(async () => {
            const ticket = await supportPort.claimAsStaff(staffId, ticketId);
            return {
              ticketId: ticket.id,
              ticketCode: ticket.ticketCode,
              status: ticket.status,
              assignedToId: ticket.assignedToId,
              version: ticket.version,
            };
          }),
      );

      server.registerTool(
        'admin_reply_support_ticket',
        {
          description:
            'Send a CSKH reply (or internal note when isInternal=true) on a support ticket. Requires SUPPORT_WRITE permission and HITL confirmation when emailing customers.',
          inputSchema: {
            ticketId: z.string().trim().min(1),
            body: z.string().trim().min(1).max(4000),
            nextStatus: z.nativeEnum(SupportTicketStatus).optional(),
            isInternal: z.boolean().optional(),
            expectedVersion: z.number().int().positive().optional(),
          },
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
          },
        },
        async ({ ticketId, body, nextStatus, isInternal, expectedVersion }) =>
          runMcpTool(async () => {
            const ticket = await supportPort.replyAsStaff(staffId, ticketId, {
              body,
              nextStatus,
              isInternal,
              expectedVersion,
            });
            return {
              ticketId: ticket.id,
              ticketCode: ticket.ticketCode,
              status: ticket.status,
              version: ticket.version,
              messageCount: ticket.messageCount,
            };
          }),
      );

      server.registerTool(
        'admin_update_support_ticket',
        {
          description:
            'Update support ticket status, priority, or assignee. Requires SUPPORT_WRITE permission.',
          inputSchema: {
            ticketId: z.string().trim().min(1),
            status: z.nativeEnum(SupportTicketStatus).optional(),
            priority: z.nativeEnum(SupportTicketPriority).optional(),
            assignedToId: z.string().trim().nullable().optional(),
            expectedVersion: z.number().int().positive().optional(),
          },
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
          },
        },
        async ({ ticketId, status, priority, assignedToId, expectedVersion }) =>
          runMcpTool(async () => {
            const ticket = await supportPort.updateAsAdmin(
              ticketId,
              { status, priority, assignedToId, expectedVersion },
              staffId,
            );
            return {
              ticketId: ticket.id,
              ticketCode: ticket.ticketCode,
              status: ticket.status,
              priority: ticket.priority,
              assignedToId: ticket.assignedToId,
              version: ticket.version,
            };
          }),
      );
    }
  }

  private registerCatalogTools(
    server: McpServer,
    caps: OpsRegistrarOptions,
  ): void {
    if (caps.canReadProducts) {
      server.registerTool(
        'admin_list_products',
        {
          description:
            'List products across all statuses (DRAFT, PUBLISHED, ARCHIVED) with cursor, category, or search filter.',
          inputSchema: {
            limit: z.number().int().min(1).max(50).optional(),
            cursor: z.string().trim().optional(),
            categoryId: z.string().trim().optional(),
            search: z.string().trim().max(120).optional(),
            status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
          },
          annotations: MCP_READ_ONLY_ANNOTATIONS,
        },
        async (args) =>
          runMcpTool(() =>
            this.opsPort.listProducts({
              limit: args.limit ?? 20,
              cursor: args.cursor,
              categoryId: args.categoryId,
              search: args.search,
              status: args.status,
            }),
          ),
      );

      server.registerTool(
        'admin_product_counts',
        {
          description:
            'Count products grouped by status (ALL, DRAFT, PUBLISHED, ARCHIVED).',
          inputSchema: {},
          annotations: MCP_READ_ONLY_ANNOTATIONS,
        },
        async () => runMcpTool(() => this.opsPort.getProductCounts()),
      );

      server.registerTool(
        'admin_get_product_detail',
        {
          description:
            'Get admin detail for a product in any status (including DRAFT or ARCHIVED) by productId.',
          inputSchema: {
            productId: z.string().trim().min(1),
          },
          annotations: MCP_READ_ONLY_ANNOTATIONS,
        },
        async ({ productId }) =>
          runMcpTool(() => this.opsPort.getProductDetail(productId)),
      );
    }

    if (caps.canUpdateProducts) {
      server.registerTool(
        'admin_set_product_publish',
        {
          description:
            'Publish or unpublish a product by productId. Requires PRODUCTS_UPDATE permission and HITL confirmation.',
          inputSchema: {
            productId: z.string().trim().min(1),
            published: z.boolean(),
          },
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
          },
        },
        async ({ productId, published }) =>
          runMcpTool(() =>
            this.opsPort.setProductPublish(productId, published),
          ),
      );
    }
  }

  private registerVoucherTools(
    server: McpServer,
    caps: OpsRegistrarOptions,
  ): void {
    if (caps.canReadVouchers) {
      server.registerTool(
        'admin_list_vouchers',
        {
          description:
            'List platform vouchers for Admin Ops with status filter and keyword search.',
          inputSchema: {
            page: z.number().int().min(1).max(100).optional(),
            limit: z.number().int().min(1).max(50).optional(),
            status: z
              .enum(['ACTIVE', 'UPCOMING', 'EXPIRED', 'DISABLED'])
              .optional(),
            search: z.string().trim().max(100).optional(),
          },
          annotations: MCP_READ_ONLY_ANNOTATIONS,
        },
        async (args) =>
          runMcpTool(() =>
            this.opsPort.listVouchers({
              page: args.page ?? 1,
              limit: args.limit ?? 20,
              status: args.status,
              search: args.search,
            }),
          ),
      );

      server.registerTool(
        'admin_voucher_kpis',
        {
          description:
            'Get voucher KPIs (activeCount, totalUsedCount, totalRevenueDriven, totalDiscountAmount).',
          inputSchema: {},
          annotations: MCP_READ_ONLY_ANNOTATIONS,
        },
        async () => runMcpTool(() => this.opsPort.getVoucherKpis()),
      );
    }

    if (caps.canUpdateVouchers) {
      server.registerTool(
        'admin_toggle_voucher_status',
        {
          description:
            'Enable or disable a voucher by voucherId. Requires VOUCHERS_UPDATE permission and HITL confirmation.',
          inputSchema: {
            voucherId: z.string().trim().min(1),
            active: z.boolean(),
          },
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
          },
        },
        async ({ voucherId, active }) =>
          runMcpTool(() => this.opsPort.toggleVoucherStatus(voucherId, active)),
      );
    }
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
