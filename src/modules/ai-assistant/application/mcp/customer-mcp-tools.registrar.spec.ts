import { describe, it, expect, vi, beforeEach } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { ICatalogToolPort } from '../ports/catalog-tool.port.js';
import type { ICustomerCommercePort } from '../ports/customer-commerce.port.js';
import { GuestMcpToolsRegistrar } from './guest-mcp-tools.registrar.js';
import { CustomerMcpToolsRegistrar } from './customer-mcp-tools.registrar.js';

async function connectCustomerClient(
  registrar: CustomerMcpToolsRegistrar,
  userId: string,
): Promise<{ client: Client; close: () => Promise<void> }> {
  const server = new McpServer({ name: 'test-customer', version: '1.0.0' });
  registrar.register(server, userId);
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

describe('CustomerMcpToolsRegistrar', () => {
  let commercePort: {
    getCart: ReturnType<typeof vi.fn>;
    addToCart: ReturnType<typeof vi.fn>;
    setCartItemQuantity: ReturnType<typeof vi.fn>;
    removeCartItem: ReturnType<typeof vi.fn>;
    clearCart: ReturnType<typeof vi.fn>;
    listVouchers: ReturnType<typeof vi.fn>;
    findBestVoucherForCart: ReturnType<typeof vi.fn>;
    previewVoucher: ReturnType<typeof vi.fn>;
    listAddresses: ReturnType<typeof vi.fn>;
    addMyAddress: ReturnType<typeof vi.fn>;
    setDefaultAddress: ReturnType<typeof vi.fn>;
    estimateShippingFee: ReturnType<typeof vi.fn>;
    listOrders: ReturnType<typeof vi.fn>;
    getOrderCounts: ReturnType<typeof vi.fn>;
    getOrderDetail: ReturnType<typeof vi.fn>;
    listOrderPayments: ReturnType<typeof vi.fn>;
    getOrderReviewStatus: ReturnType<typeof vi.fn>;
    cancelMyOrder: ReturnType<typeof vi.fn>;
    reorderFromOrder: ReturnType<typeof vi.fn>;
    getMyProfile: ReturnType<typeof vi.fn>;
    listMyNotifications: ReturnType<typeof vi.fn>;
  };
  let registrar: CustomerMcpToolsRegistrar;

  beforeEach(() => {
    const catalogPort: ICatalogToolPort = {
      searchProducts: vi.fn(),
      suggestProducts: vi.fn(),
      getProductDetail: vi.fn(),
      getCategories: vi.fn(),
      getProductFacets: vi.fn(),
      getProductReviews: vi.fn(),
      listProvinces: vi.fn(),
      listWards: vi.fn(),
    };
    commercePort = {
      getCart: vi.fn(),
      addToCart: vi.fn(),
      setCartItemQuantity: vi.fn(),
      removeCartItem: vi.fn(),
      clearCart: vi.fn(),
      listVouchers: vi.fn(),
      findBestVoucherForCart: vi.fn(),
      previewVoucher: vi.fn(),
      listAddresses: vi.fn(),
      addMyAddress: vi.fn(),
      setDefaultAddress: vi.fn(),
      estimateShippingFee: vi.fn(),
      listOrders: vi.fn(),
      getOrderCounts: vi.fn(),
      getOrderDetail: vi.fn(),
      listOrderPayments: vi.fn(),
      getOrderReviewStatus: vi.fn(),
      cancelMyOrder: vi.fn(),
      reorderFromOrder: vi.fn(),
      getMyProfile: vi.fn(),
      listMyNotifications: vi.fn(),
    };
    registrar = new CustomerMcpToolsRegistrar(
      commercePort as unknown as ICustomerCommercePort,
      new GuestMcpToolsRegistrar(catalogPort),
    );
  });

  it('never exposes place_order, start_payment, or admin tools to customer MCP', async () => {
    const { client, close } = await connectCustomerClient(registrar, 'user-a');
    try {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name);
      expect(names).toContain('prepare_checkout_draft');
      expect(names).toContain('find_best_voucher_for_cart');
      expect(names).toContain('add_to_cart');
      expect(names).toContain('cancel_my_order');
      expect(names).toContain('reorder_from_order');
      expect(names).not.toContain('place_order');
      expect(names).not.toContain('start_payment');
      expect(names).not.toContain('create_review');
      expect(names).not.toContain('admin_list_orders');
      expect(names).not.toContain('admin_cancel_order');
      expect(names).not.toContain('get_dashboard_kpis');
    } finally {
      await close();
    }
  });

  it('always binds cart and order calls to the verified token userId', async () => {
    commercePort.getCart.mockResolvedValue({
      items: [],
      subtotal: 0,
      lineCount: 0,
      quantityCount: 0,
    });
    commercePort.addToCart.mockResolvedValue({ skuId: 'sku-1', quantity: 2 });
    commercePort.getOrderDetail.mockResolvedValue({ id: 'ord-1' });

    const { client, close } = await connectCustomerClient(
      registrar,
      'verified-user-a',
    );
    try {
      await client.callTool({ name: 'get_cart', arguments: {} });
      expect(commercePort.getCart).toHaveBeenCalledWith('verified-user-a');

      await client.callTool({
        name: 'add_to_cart',
        arguments: { skuId: 'sku-1', quantity: 2 },
      });
      expect(commercePort.addToCart).toHaveBeenCalledWith(
        'verified-user-a',
        'sku-1',
        2,
      );

      await client.callTool({
        name: 'get_order_detail',
        arguments: { orderId: 'ord-1' },
      });
      expect(commercePort.getOrderDetail).toHaveBeenCalledWith(
        'verified-user-a',
        'ord-1',
      );
    } finally {
      await close();
    }
  });

  it('prepares CheckoutDraftView with voucher discount, shipping estimate, and blocking warnings', async () => {
    commercePort.getCart.mockResolvedValue({
      items: [
        {
          skuId: 'sku-ok',
          productId: 'prod-1',
          productName: 'Ao So Mi',
          attributes: { color: 'Trang', size: 'L' },
          quantity: 2,
          price: 200000,
          available: 10,
          flags: ['priceChanged'],
        },
        {
          skuId: 'sku-oos',
          productId: 'prod-2',
          productName: 'Quan Jean',
          attributes: { size: 'M' },
          quantity: 1,
          price: 300000,
          available: 0,
          flags: ['outOfStock'],
        },
      ],
      subtotal: 400000,
      lineCount: 2,
      quantityCount: 3,
    });
    commercePort.previewVoucher.mockResolvedValue({
      code: 'SALE50',
      name: 'Giam 50k',
      discountType: 'FIXED',
      discountAmount: 50000,
      subtotal: 400000,
      total: 350000,
    });
    commercePort.estimateShippingFee.mockResolvedValue({ shippingFee: 30000 });

    const { client, close } = await connectCustomerClient(registrar, 'user-a');
    try {
      const res = await client.callTool({
        name: 'prepare_checkout_draft',
        arguments: { addressId: 'addr-1', voucherCode: 'SALE50' },
      });
      const draft = JSON.parse(
        ((res.content as Array<{ text: string }>)[0] as { text: string }).text,
      );

      expect(draft).toEqual({
        type: 'checkout_draft',
        items: [
          {
            skuId: 'sku-ok',
            productId: 'prod-1',
            productName: 'Ao So Mi',
            skuAttributes: 'color: Trang, size: L',
            quantity: 2,
            unitPrice: 200000,
            lineTotal: 400000,
          },
        ],
        subtotal: 400000,
        voucherCode: 'SALE50',
        discountAmount: 50000,
        estimatedShippingFee: 30000,
        estimatedTotal: 380000,
        addressId: 'addr-1',
        warnings: [
          'Price of Ao So Mi updated to 200000',
          'SKU sku-oos (Quan Jean) cannot be ordered: outOfStock',
        ],
        checkoutAction: {
          method: 'POST',
          endpoint: '/api/v1/orders',
          requiresIdempotencyKey: true,
        },
      });
    } finally {
      await close();
    }
  });

  it('degrades voucher and shipping errors into warnings inside prepare_checkout_draft', async () => {
    commercePort.getCart.mockResolvedValue({
      items: [
        {
          skuId: 'sku-1',
          productId: 'p-1',
          productName: 'T-Shirt',
          attributes: {},
          quantity: 1,
          price: 100000,
          available: 5,
          flags: [],
        },
      ],
      subtotal: 100000,
      lineCount: 1,
      quantityCount: 1,
    });
    commercePort.previewVoucher.mockRejectedValue(new Error('Expired voucher'));
    commercePort.estimateShippingFee.mockRejectedValue(
      new Error('Address not found'),
    );

    const { client, close } = await connectCustomerClient(registrar, 'user-a');
    try {
      const res = await client.callTool({
        name: 'prepare_checkout_draft',
        arguments: { addressId: 'bad-addr', voucherCode: 'BAD' },
      });
      const draft = JSON.parse(
        ((res.content as Array<{ text: string }>)[0] as { text: string }).text,
      );

      expect(draft.discountAmount).toBe(0);
      expect(draft.estimatedShippingFee).toBe(0);
      expect(draft.estimatedTotal).toBe(100000);
      expect(draft.warnings).toEqual([
        'Voucher BAD: Expired voucher',
        'Shipping estimate unavailable: Address not found',
      ]);
    } finally {
      await close();
    }
  });

  it('recomputes subtotal from orderableItems when cart.subtotal includes blocked items', async () => {
    commercePort.getCart.mockResolvedValue({
      items: [
        {
          skuId: 'sku-ok',
          productId: 'prod-1',
          productName: 'Ao Polo',
          attributes: { size: 'M' },
          quantity: 2,
          price: 150000,
          available: 5,
          flags: [],
        },
        {
          skuId: 'sku-oos',
          productId: 'prod-2',
          productName: 'Quan Dai',
          attributes: { size: 'L' },
          quantity: 1,
          price: 400000,
          available: 0,
          flags: ['outOfStock'],
        },
      ],
      subtotal: 700000,
      lineCount: 2,
      quantityCount: 3,
    });
    commercePort.estimateShippingFee.mockResolvedValue({ shippingFee: 25000 });

    const { client, close } = await connectCustomerClient(registrar, 'user-a');
    try {
      const res = await client.callTool({
        name: 'prepare_checkout_draft',
        arguments: { addressId: 'addr-1' },
      });
      const draft = JSON.parse(
        ((res.content as Array<{ text: string }>)[0] as { text: string }).text,
      );

      expect(draft.subtotal).toBe(300000);
      expect(draft.estimatedShippingFee).toBe(25000);
      expect(draft.estimatedTotal).toBe(325000);
      expect(draft.items).toHaveLength(1);
    } finally {
      await close();
    }
  });

  it('ignores any spoofed userId argument and isolates Customer A vs Customer B sessions', async () => {
    commercePort.getCart.mockResolvedValue({
      items: [],
      subtotal: 0,
      lineCount: 0,
      quantityCount: 0,
    });
    commercePort.listOrders.mockResolvedValue({ data: [], meta: {} });

    const clientA = await connectCustomerClient(registrar, 'customer-a');
    const clientB = await connectCustomerClient(registrar, 'customer-b');
    try {
      await clientA.client.callTool({
        name: 'get_cart',
        arguments: { userId: 'customer-b' },
      });
      await clientB.client.callTool({
        name: 'list_my_orders',
        arguments: { limit: 10, userId: 'customer-a' },
      });

      expect(commercePort.getCart).toHaveBeenCalledWith('customer-a');
      expect(commercePort.getCart).not.toHaveBeenCalledWith('customer-b');
      expect(commercePort.listOrders).toHaveBeenCalledWith({
        userId: 'customer-b',
        limit: 10,
        cursor: undefined,
        status: undefined,
      });
      expect(commercePort.listOrders).not.toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'customer-a' }),
      );
    } finally {
      await Promise.all([clientA.close(), clientB.close()]);
    }
  });

  it('binds userId from token sub across cart mutation, voucher, address, and shipping tools', async () => {
    commercePort.setCartItemQuantity.mockResolvedValue({
      skuId: 'sku-1',
      quantity: 5,
    });
    commercePort.removeCartItem.mockResolvedValue(undefined);
    commercePort.listVouchers.mockResolvedValue([{ code: 'SALE50' }]);
    commercePort.previewVoucher.mockResolvedValue({
      code: 'SALE50',
      discountAmount: 50000,
    });
    commercePort.listAddresses.mockResolvedValue([{ id: 'addr-1' }]);
    commercePort.estimateShippingFee.mockResolvedValue({ shippingFee: 30000 });

    const { client, close } = await connectCustomerClient(
      registrar,
      'verified-user-a',
    );
    try {
      await client.callTool({
        name: 'set_cart_item_qty',
        arguments: { skuId: 'sku-1', quantity: 5 },
      });
      expect(commercePort.setCartItemQuantity).toHaveBeenCalledWith(
        'verified-user-a',
        'sku-1',
        5,
      );

      const rmRes = await client.callTool({
        name: 'remove_cart_item',
        arguments: { skuId: 'sku-1' },
      });
      expect(commercePort.removeCartItem).toHaveBeenCalledWith(
        'verified-user-a',
        'sku-1',
      );
      expect(JSON.parse((rmRes.content[0] as { text: string }).text)).toEqual({
        removed: true,
        skuId: 'sku-1',
      });

      await client.callTool({ name: 'list_my_vouchers', arguments: {} });
      expect(commercePort.listVouchers).toHaveBeenCalledWith('verified-user-a');

      await client.callTool({
        name: 'preview_voucher',
        arguments: { code: 'SALE50' },
      });
      expect(commercePort.previewVoucher).toHaveBeenCalledWith(
        'verified-user-a',
        'SALE50',
      );

      await client.callTool({ name: 'list_my_addresses', arguments: {} });
      expect(commercePort.listAddresses).toHaveBeenCalledWith(
        'verified-user-a',
      );

      await client.callTool({
        name: 'estimate_shipping_fee',
        arguments: { addressId: 'addr-1', weightInGrams: 500 },
      });
      expect(commercePort.estimateShippingFee).toHaveBeenCalledWith({
        userId: 'verified-user-a',
        addressId: 'addr-1',
        wardCode: undefined,
        weightInGrams: 500,
      });

      commercePort.cancelMyOrder.mockResolvedValue({
        cancelled: true,
        orderId: 'ord-cancel-1',
      });
      await client.callTool({
        name: 'cancel_my_order',
        arguments: { orderId: 'ord-cancel-1' },
      });
      expect(commercePort.cancelMyOrder).toHaveBeenCalledWith(
        'verified-user-a',
        'ord-cancel-1',
      );

      commercePort.reorderFromOrder.mockResolvedValue({
        orderId: 'ord-old-1',
        addedCount: 2,
        addedSkuIds: ['sku-1', 'sku-2'],
        skipped: [],
      });
      await client.callTool({
        name: 'reorder_from_order',
        arguments: { orderId: 'ord-old-1' },
      });
      expect(commercePort.reorderFromOrder).toHaveBeenCalledWith(
        'verified-user-a',
        'ord-old-1',
      );
    } finally {
      await close();
    }
  });

  it('registers support tools with aiSessionId and scopes list/get/reply strictly to token userId', async () => {
    const catalogPort: ICatalogToolPort = {
      searchProducts: vi.fn(),
      suggestProducts: vi.fn(),
      getProductDetail: vi.fn(),
      getCategories: vi.fn(),
      getProductFacets: vi.fn(),
      getProductReviews: vi.fn(),
      listProvinces: vi.fn(),
      listWards: vi.fn(),
    };
    const supportPort = {
      createFromAi: vi.fn().mockResolvedValue({
        type: 'support_ticket_created',
        ticketId: 'tkt_1',
        ticketCode: 'TK-001',
        subject: 'Đơn lỗi',
        category: 'ORDER_ISSUE',
        status: 'OPEN',
      }),
      listCustomerTickets: vi.fn().mockResolvedValue({
        data: [],
        meta: { page: 1, limit: 10, total: 0, totalPages: 1, hasMore: false },
      }),
      getCustomerTicketDetail: vi.fn().mockResolvedValue({
        id: 'tkt_1',
        ticketCode: 'TK-001',
        subject: 'Đơn lỗi',
        category: 'ORDER_ISSUE',
        priority: 'NORMAL',
        status: 'OPEN',
        orderId: 'ord-1',
        updatedAt: new Date('2026-12-02T00:00:00.000Z'),
        messages: [],
      }),
      replyAsCustomer: vi.fn().mockResolvedValue({
        id: 'tkt_1',
        ticketCode: 'TK-001',
        status: 'IN_PROGRESS',
        messageCount: 2,
        updatedAt: new Date('2026-12-02T01:00:00.000Z'),
      }),
      getAdminTicketCounts: vi.fn(),
      listAdminTickets: vi.fn(),
      getAdminTicketDetail: vi.fn(),
      claimAsStaff: vi.fn(),
      replyAsStaff: vi.fn(),
      updateAsAdmin: vi.fn(),
    };

    const withSupport = new CustomerMcpToolsRegistrar(
      commercePort as unknown as ICustomerCommercePort,
      new GuestMcpToolsRegistrar(catalogPort),
      supportPort as never,
    );

    const { client, close } = await connectCustomerClient(
      withSupport,
      'cust-support-1',
    );
    try {
      const sessionUuid = '11111111-1111-4111-8111-111111111111';
      await client.callTool({
        name: 'create_support_ticket',
        arguments: {
          subject: 'Cần hỗ trợ đơn hàng',
          description: 'Đơn giao thiếu sản phẩm cần hỗ trợ gấp',
          aiSessionId: sessionUuid,
        },
      });
      expect(supportPort.createFromAi).toHaveBeenCalledWith(
        'cust-support-1',
        expect.objectContaining({ aiSessionId: sessionUuid }),
      );

      await client.callTool({
        name: 'list_my_support_tickets',
        arguments: { limit: 5 },
      });
      expect(supportPort.listCustomerTickets).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'cust-support-1', limit: 5 }),
      );

      await client.callTool({
        name: 'get_my_support_ticket',
        arguments: { ticketId: 'tkt_1' },
      });
      expect(supportPort.getCustomerTicketDetail).toHaveBeenCalledWith(
        'cust-support-1',
        'tkt_1',
      );

      await client.callTool({
        name: 'reply_support_ticket',
        arguments: { ticketId: 'tkt_1', body: 'Mình gửi thêm mã vận đơn' },
      });
      expect(supportPort.replyAsCustomer).toHaveBeenCalledWith(
        'cust-support-1',
        'tkt_1',
        'Mình gửi thêm mã vận đơn',
      );
    } finally {
      await close();
    }
  });

  it('executes new self-service customer tools strictly scoped to token userId', async () => {
    commercePort.clearCart.mockResolvedValue({ cleared: true });
    commercePort.getOrderCounts.mockResolvedValue({ DELIVERED: 2 });
    commercePort.listOrderPayments.mockResolvedValue([]);
    commercePort.getOrderReviewStatus.mockResolvedValue({
      orderId: 'ord-1',
      orderStatus: 'DELIVERED',
      items: [],
    });
    commercePort.getMyProfile.mockResolvedValue({
      id: 'cust-self-1',
      displayName: 'Minh',
      email: 'minh@example.com',
      role: 'CUSTOMER',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    commercePort.listMyNotifications.mockResolvedValue({
      unreadCount: 1,
      items: [],
      meta: { hasMore: false, nextCursor: null },
    });
    commercePort.addMyAddress.mockResolvedValue({ id: 'addr-new' });
    commercePort.setDefaultAddress.mockResolvedValue({
      id: 'addr-new',
      isDefault: true,
    });

    const { client, close } = await connectCustomerClient(
      registrar,
      'cust-self-1',
    );
    try {
      await client.callTool({ name: 'clear_cart', arguments: {} });
      expect(commercePort.clearCart).toHaveBeenCalledWith('cust-self-1');

      await client.callTool({ name: 'get_my_order_counts', arguments: {} });
      expect(commercePort.getOrderCounts).toHaveBeenCalledWith('cust-self-1');

      await client.callTool({
        name: 'get_order_payments',
        arguments: { orderId: 'ord-1' },
      });
      expect(commercePort.listOrderPayments).toHaveBeenCalledWith(
        'cust-self-1',
        'ord-1',
      );

      await client.callTool({
        name: 'get_order_review_status',
        arguments: { orderId: 'ord-1' },
      });
      expect(commercePort.getOrderReviewStatus).toHaveBeenCalledWith(
        'cust-self-1',
        'ord-1',
      );

      await client.callTool({ name: 'get_my_profile', arguments: {} });
      expect(commercePort.getMyProfile).toHaveBeenCalledWith('cust-self-1');

      await client.callTool({
        name: 'list_my_notifications',
        arguments: { unreadOnly: true, limit: 5 },
      });
      expect(commercePort.listMyNotifications).toHaveBeenCalledWith({
        userId: 'cust-self-1',
        unreadOnly: true,
        limit: 5,
        cursor: undefined,
      });

      await client.callTool({
        name: 'add_my_address',
        arguments: {
          recipientName: 'Minh',
          phone: '0901234567',
          wardCode: '00001',
          street: '123 Lê Lợi',
        },
      });
      expect(commercePort.addMyAddress).toHaveBeenCalledWith(
        'cust-self-1',
        expect.objectContaining({ wardCode: '00001', street: '123 Lê Lợi' }),
      );

      await client.callTool({
        name: 'set_default_address',
        arguments: { addressId: 'addr-new' },
      });
      expect(commercePort.setDefaultAddress).toHaveBeenCalledWith(
        'cust-self-1',
        'addr-new',
      );
    } finally {
      await close();
    }
  });
});
