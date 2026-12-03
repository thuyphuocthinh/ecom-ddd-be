import { describe, it, expect, vi, beforeEach } from 'vitest';
import { KnowledgeAudience } from '@prisma/client';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { IKnowledgeToolPort } from '../ports/knowledge-tool.port.js';
import type { IOpsToolPort } from '../ports/ops-tool.port.js';
import { OpsMcpToolsRegistrar } from './ops-mcp-tools.registrar.js';

async function listToolsFor(
  registerFn: (server: McpServer) => void,
): Promise<{ client: Client; tools: string[]; close: () => Promise<void> }> {
  const server = new McpServer({ name: 'test-ops', version: '1.0.0' });
  registerFn(server);
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  const { tools } = await client.listTools();
  return {
    client,
    tools: tools.map((t) => t.name).sort(),
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

describe('OpsMcpToolsRegistrar', () => {
  let opsPort: {
    listOrders: ReturnType<typeof vi.fn>;
    getOrderDetail: ReturnType<typeof vi.fn>;
    getOrderCounts: ReturnType<typeof vi.fn>;
    listInventory: ReturnType<typeof vi.fn>;
    getInventoryStats: ReturnType<typeof vi.fn>;
    getDashboardKpis: ReturnType<typeof vi.fn>;
    getRevenueChart: ReturnType<typeof vi.fn>;
    getTopProducts: ReturnType<typeof vi.fn>;
    getPendingOrdersStockRisk: ReturnType<typeof vi.fn>;
    getSalesSummaryByRange: ReturnType<typeof vi.fn>;
    cancelOrder: ReturnType<typeof vi.fn>;
  };
  let registrar: OpsMcpToolsRegistrar;

  beforeEach(() => {
    opsPort = {
      listOrders: vi.fn(),
      getOrderDetail: vi.fn(),
      getOrderCounts: vi.fn(),
      listInventory: vi.fn(),
      getInventoryStats: vi.fn(),
      getDashboardKpis: vi.fn(),
      getRevenueChart: vi.fn(),
      getTopProducts: vi.fn(),
      getPendingOrdersStockRisk: vi.fn(),
      getSalesSummaryByRange: vi.fn(),
      cancelOrder: vi.fn(),
    };
    registrar = new OpsMcpToolsRegistrar(opsPort as unknown as IOpsToolPort);
  });

  it('isolates ops-orders, ops-inventory, and ops-analytics into strictly separate tool sets', async () => {
    const orders = await listToolsFor((s) => registrar.registerOrders(s));
    const inventory = await listToolsFor((s) => registrar.registerInventory(s));
    const analytics = await listToolsFor((s) => registrar.registerAnalytics(s));
    try {
      expect(orders.tools).toEqual([
        'admin_get_order',
        'admin_list_orders',
        'admin_order_counts',
        'admin_pending_orders_stock_risk',
      ]);
      expect(inventory.tools).toEqual([
        'admin_pending_orders_stock_risk',
        'get_inventory_stats',
        'list_inventory',
      ]);
      expect(analytics.tools).toEqual([
        'admin_sales_summary_by_range',
        'get_dashboard_kpis',
        'get_revenue_chart',
        'get_top_products',
      ]);
    } finally {
      await Promise.all([orders.close(), inventory.close(), analytics.close()]);
    }
  });

  it('applies default pagination and range parameters when omitted', async () => {
    opsPort.listOrders.mockResolvedValue({ data: [], meta: {} });
    opsPort.getDashboardKpis.mockResolvedValue({ revenue: 100 });

    const orders = await listToolsFor((s) => registrar.registerOrders(s));
    const analytics = await listToolsFor((s) => registrar.registerAnalytics(s));
    try {
      await orders.client.callTool({
        name: 'admin_list_orders',
        arguments: {},
      });
      expect(opsPort.listOrders).toHaveBeenCalledWith({
        page: 1,
        limit: 20,
        status: undefined,
        paymentMethod: undefined,
        q: undefined,
      });

      await analytics.client.callTool({
        name: 'get_dashboard_kpis',
        arguments: {},
      });
      expect(opsPort.getDashboardKpis).toHaveBeenCalledWith(7);
    } finally {
      await Promise.all([orders.close(), analytics.close()]);
    }
  });

  it('executes remaining ops tools (admin_get_order, admin_order_counts, list_inventory, get_inventory_stats, get_revenue_chart, get_top_products)', async () => {
    opsPort.getOrderDetail.mockResolvedValue({ id: 'ord-9' });
    opsPort.getOrderCounts.mockResolvedValue({ CONFIRMED: 2 });
    opsPort.listInventory.mockResolvedValue({ data: [], meta: {} });
    opsPort.getInventoryStats.mockResolvedValue({ lowStockCount: 1 });
    opsPort.getRevenueChart.mockResolvedValue({ points: [] });
    opsPort.getTopProducts.mockResolvedValue([{ id: 'p1' }]);

    const orders = await listToolsFor((s) => registrar.registerOrders(s));
    const inventory = await listToolsFor((s) => registrar.registerInventory(s));
    const analytics = await listToolsFor((s) => registrar.registerAnalytics(s));
    try {
      await orders.client.callTool({
        name: 'admin_get_order',
        arguments: { orderId: 'ord-9' },
      });
      expect(opsPort.getOrderDetail).toHaveBeenCalledWith('ord-9');

      await orders.client.callTool({
        name: 'admin_order_counts',
        arguments: {},
      });
      expect(opsPort.getOrderCounts).toHaveBeenCalledTimes(1);

      await inventory.client.callTool({
        name: 'list_inventory',
        arguments: { status: 'LOW' },
      });
      expect(opsPort.listInventory).toHaveBeenCalledWith({
        page: 1,
        limit: 20,
        status: 'LOW',
        q: undefined,
      });

      await inventory.client.callTool({
        name: 'get_inventory_stats',
        arguments: {},
      });
      expect(opsPort.getInventoryStats).toHaveBeenCalledTimes(1);

      await analytics.client.callTool({
        name: 'get_revenue_chart',
        arguments: { rangeDays: 30 },
      });
      expect(opsPort.getRevenueChart).toHaveBeenCalledWith(30);

      await analytics.client.callTool({
        name: 'get_top_products',
        arguments: {},
      });
      expect(opsPort.getTopProducts).toHaveBeenCalledWith(5);

      opsPort.getPendingOrdersStockRisk.mockResolvedValue({
        checkedOrderItems: 1,
        atRiskSkus: [],
      });
      await orders.client.callTool({
        name: 'admin_pending_orders_stock_risk',
        arguments: { limitOrders: 15 },
      });
      expect(opsPort.getPendingOrdersStockRisk).toHaveBeenCalledWith(15);

      opsPort.getSalesSummaryByRange.mockResolvedValue({ totalOrders: 10 });
      await analytics.client.callTool({
        name: 'admin_sales_summary_by_range',
        arguments: {
          fromDate: '2026-11-01T00:00:00Z',
          toDate: '2026-11-30T23:59:59Z',
        },
      });
      expect(opsPort.getSalesSummaryByRange).toHaveBeenCalledWith({
        fromDate: '2026-11-01T00:00:00Z',
        toDate: '2026-11-30T23:59:59Z',
      });
    } finally {
      await Promise.all([orders.close(), inventory.close(), analytics.close()]);
    }
  });

  it('registers search_help_docs on all ops domains including ADMIN_OPS scope', async () => {
    const knowledgePort: IKnowledgeToolPort = {
      searchHelpDocs: vi.fn().mockResolvedValue({ query: 'rbac', hits: [] }),
    };
    const opsRegistrar = new OpsMcpToolsRegistrar(
      opsPort as unknown as IOpsToolPort,
      knowledgePort,
    );
    const [orders, inventory, analytics] = await Promise.all([
      listToolsFor((s) => opsRegistrar.registerOrders(s)),
      listToolsFor((s) => opsRegistrar.registerInventory(s)),
      listToolsFor((s) => opsRegistrar.registerAnalytics(s)),
    ]);

    try {
      expect(orders.tools).toContain('search_help_docs');
      expect(inventory.tools).toContain('search_help_docs');
      expect(analytics.tools).toContain('search_help_docs');

      await orders.client.callTool({
        name: 'search_help_docs',
        arguments: { query: 'hoàn kho' },
      });
      expect(knowledgePort.searchHelpDocs).toHaveBeenCalledWith({
        query: 'hoàn kho',
        allowedAudiences: [
          KnowledgeAudience.STOREFRONT,
          KnowledgeAudience.ADMIN_OPS,
          KnowledgeAudience.ALL,
        ],
        category: undefined,
        limit: 4,
      });
    } finally {
      await Promise.all([orders.close(), inventory.close(), analytics.close()]);
    }
  });

  it('registers destructive admin_cancel_order only when canWriteOrders is true', async () => {
    opsPort.cancelOrder.mockResolvedValue({
      cancelled: true,
      orderId: 'ord-7',
    });
    const writableOrders = await listToolsFor((s) =>
      registrar.registerOrders(s, true),
    );
    try {
      expect(writableOrders.tools).toContain('admin_cancel_order');
      await writableOrders.client.callTool({
        name: 'admin_cancel_order',
        arguments: {
          orderId: 'ord-7',
          reason: 'Khách yêu cầu hủy qua hotline',
        },
      });
      expect(opsPort.cancelOrder).toHaveBeenCalledWith(
        'ord-7',
        'Khách yêu cầu hủy qua hotline',
      );
    } finally {
      await writableOrders.close();
    }
  });

  it('registers admin_support_ticket_counts and admin_list_support_tickets only when canReadSupport is true', async () => {
    const supportPort = {
      createFromAi: vi.fn(),
      listCustomerTickets: vi.fn(),
      getCustomerTicketDetail: vi.fn(),
      getAdminTicketCounts: vi
        .fn()
        .mockResolvedValue({ OPEN: 3, IN_PROGRESS: 1, total: 4 }),
      listAdminTickets: vi.fn().mockResolvedValue({
        data: [],
        meta: { page: 1, limit: 20, total: 0, totalPages: 1, hasMore: false },
      }),
    };
    const withSupport = new OpsMcpToolsRegistrar(
      opsPort as unknown as IOpsToolPort,
      undefined,
      supportPort as never,
    );

    const withoutPerm = await listToolsFor((s) =>
      withSupport.registerOrders(s, false, false),
    );
    const withPerm = await listToolsFor((s) =>
      withSupport.registerOrders(s, false, true),
    );
    try {
      expect(withoutPerm.tools).not.toContain('admin_support_ticket_counts');
      expect(withoutPerm.tools).not.toContain('admin_list_support_tickets');

      expect(withPerm.tools).toContain('admin_support_ticket_counts');
      expect(withPerm.tools).toContain('admin_list_support_tickets');

      await withPerm.client.callTool({
        name: 'admin_support_ticket_counts',
        arguments: {},
      });
      expect(supportPort.getAdminTicketCounts).toHaveBeenCalledTimes(1);

      await withPerm.client.callTool({
        name: 'admin_list_support_tickets',
        arguments: { unassignedOnly: true, limit: 5 },
      });
      expect(supportPort.listAdminTickets).toHaveBeenCalledWith(
        expect.objectContaining({ unassignedOnly: true, limit: 5 }),
      );
    } finally {
      await Promise.all([withoutPerm.close(), withPerm.close()]);
    }
  });
});
