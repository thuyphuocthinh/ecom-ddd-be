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
    shipOrder: ReturnType<typeof vi.fn>;
    deliverOrder: ReturnType<typeof vi.fn>;
    adjustInventoryStock: ReturnType<typeof vi.fn>;
    listProducts: ReturnType<typeof vi.fn>;
    getProductCounts: ReturnType<typeof vi.fn>;
    getProductDetail: ReturnType<typeof vi.fn>;
    setProductPublish: ReturnType<typeof vi.fn>;
    listVouchers: ReturnType<typeof vi.fn>;
    getVoucherKpis: ReturnType<typeof vi.fn>;
    toggleVoucherStatus: ReturnType<typeof vi.fn>;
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
      shipOrder: vi.fn(),
      deliverOrder: vi.fn(),
      adjustInventoryStock: vi.fn(),
      listProducts: vi.fn(),
      getProductCounts: vi.fn(),
      getProductDetail: vi.fn(),
      setProductPublish: vi.fn(),
      listVouchers: vi.fn(),
      getVoucherKpis: vi.fn(),
      toggleVoucherStatus: vi.fn(),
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
      getAdminTicketDetail: vi.fn().mockResolvedValue({
        id: 'tkt-1',
        ticketCode: 'TK-001',
        subject: 'Đơn kẹt',
        category: 'ORDER_ISSUE',
        priority: 'HIGH',
        status: 'OPEN',
        version: 1,
        orderId: 'ord-1',
        aiHandoverSummary: 'Tóm tắt AI',
        customer: { id: 'cust-1', displayName: 'Minh', email: 'm@x.com' },
        assignedTo: null,
        updatedAt: new Date('2026-12-06T00:00:00.000Z'),
        messages: [],
      }),
      claimAsStaff: vi.fn().mockResolvedValue({
        id: 'tkt-1',
        ticketCode: 'TK-001',
        status: 'IN_PROGRESS',
        assignedToId: 'staff-1',
        version: 2,
      }),
      replyAsStaff: vi.fn().mockResolvedValue({
        id: 'tkt-1',
        ticketCode: 'TK-001',
        status: 'WAITING_CUSTOMER',
        version: 3,
        messageCount: 2,
      }),
      updateAsAdmin: vi.fn().mockResolvedValue({
        id: 'tkt-1',
        ticketCode: 'TK-001',
        status: 'RESOLVED',
        priority: 'HIGH',
        assignedToId: 'staff-1',
        version: 4,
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
      withSupport.registerOrders(s, {
        canReadSupport: true,
        canWriteSupport: true,
        staffId: 'staff-1',
      }),
    );
    try {
      expect(withoutPerm.tools).not.toContain('admin_support_ticket_counts');
      expect(withoutPerm.tools).not.toContain('admin_list_support_tickets');
      expect(withoutPerm.tools).not.toContain('admin_get_support_ticket');
      expect(withoutPerm.tools).not.toContain('admin_claim_support_ticket');

      expect(withPerm.tools).toContain('admin_support_ticket_counts');
      expect(withPerm.tools).toContain('admin_list_support_tickets');
      expect(withPerm.tools).toContain('admin_get_support_ticket');
      expect(withPerm.tools).toContain('admin_claim_support_ticket');
      expect(withPerm.tools).toContain('admin_reply_support_ticket');
      expect(withPerm.tools).toContain('admin_update_support_ticket');

      await withPerm.client.callTool({
        name: 'admin_get_support_ticket',
        arguments: { ticketId: 'tkt-1' },
      });
      expect(supportPort.getAdminTicketDetail).toHaveBeenCalledWith('tkt-1');

      await withPerm.client.callTool({
        name: 'admin_claim_support_ticket',
        arguments: { ticketId: 'tkt-1' },
      });
      expect(supportPort.claimAsStaff).toHaveBeenCalledWith('staff-1', 'tkt-1');

      await withPerm.client.callTool({
        name: 'admin_reply_support_ticket',
        arguments: { ticketId: 'tkt-1', body: 'Đang kiểm tra đơn ạ' },
      });
      expect(supportPort.replyAsStaff).toHaveBeenCalledWith(
        'staff-1',
        'tkt-1',
        expect.objectContaining({ body: 'Đang kiểm tra đơn ạ' }),
      );

      await withPerm.client.callTool({
        name: 'admin_update_support_ticket',
        arguments: { ticketId: 'tkt-1', status: 'RESOLVED' },
      });
      expect(supportPort.updateAsAdmin).toHaveBeenCalledWith(
        'tkt-1',
        expect.objectContaining({ status: 'RESOLVED' }),
        'staff-1',
      );
    } finally {
      await Promise.all([withoutPerm.close(), withPerm.close()]);
    }
  });

  it('registers status, inventory adjust, admin catalog and voucher tools only when capabilities are granted', async () => {
    opsPort.shipOrder.mockResolvedValue({ id: 'ord-1', status: 'SHIPPING' });
    opsPort.deliverOrder.mockResolvedValue({
      id: 'ord-1',
      status: 'DELIVERED',
    });
    opsPort.adjustInventoryStock.mockResolvedValue({
      skuId: 'sku-1',
      totalStock: 25,
    });
    opsPort.listProducts.mockResolvedValue({ data: [], meta: {} });
    opsPort.getProductCounts.mockResolvedValue({ ALL: 10, DRAFT: 2 });
    opsPort.getProductDetail.mockResolvedValue({ id: 'prod-1' });
    opsPort.setProductPublish.mockResolvedValue({
      id: 'prod-1',
      status: 'PUBLISHED',
    });
    opsPort.listVouchers.mockResolvedValue({ data: [], meta: {} });
    opsPort.getVoucherKpis.mockResolvedValue({ activeCount: 3 });
    opsPort.toggleVoucherStatus.mockResolvedValue({
      id: 'v-1',
      status: 'DISABLED',
    });

    const orders = await listToolsFor((s) =>
      registrar.registerOrders(s, { canUpdateOrderStatus: true }),
    );
    const inventory = await listToolsFor((s) =>
      registrar.registerInventory(s, {
        canAdjustInventory: true,
        canReadProducts: true,
        canUpdateProducts: true,
      }),
    );
    const analytics = await listToolsFor((s) =>
      registrar.registerAnalytics(s, {
        canReadProducts: true,
        canUpdateProducts: true,
        canReadVouchers: true,
        canUpdateVouchers: true,
      }),
    );

    try {
      await orders.client.callTool({
        name: 'admin_ship_order',
        arguments: { orderId: 'ord-1', weightInGrams: 500 },
      });
      expect(opsPort.shipOrder).toHaveBeenCalledWith('ord-1', {
        weightInGrams: 500,
      });

      await orders.client.callTool({
        name: 'admin_deliver_order',
        arguments: { orderId: 'ord-1' },
      });
      expect(opsPort.deliverOrder).toHaveBeenCalledWith('ord-1');

      await inventory.client.callTool({
        name: 'admin_adjust_inventory_stock',
        arguments: { skuId: 'sku-1', totalStock: 25 },
      });
      expect(opsPort.adjustInventoryStock).toHaveBeenCalledWith('sku-1', 25);

      await inventory.client.callTool({
        name: 'admin_list_products',
        arguments: { status: 'DRAFT' },
      });
      expect(opsPort.listProducts).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'DRAFT' }),
      );

      await analytics.client.callTool({
        name: 'admin_voucher_kpis',
        arguments: {},
      });
      expect(opsPort.getVoucherKpis).toHaveBeenCalledTimes(1);

      await analytics.client.callTool({
        name: 'admin_toggle_voucher_status',
        arguments: { voucherId: 'v-1', active: false },
      });
      expect(opsPort.toggleVoucherStatus).toHaveBeenCalledWith('v-1', false);

      await analytics.client.callTool({
        name: 'admin_set_product_publish',
        arguments: { productId: 'prod-1', published: true },
      });
      expect(opsPort.setProductPublish).toHaveBeenCalledWith('prod-1', true);
    } finally {
      await Promise.all([orders.close(), inventory.close(), analytics.close()]);
    }
  });
});
